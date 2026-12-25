/**
 * Runtime system for the independent GameModule `night_campus`.
 *
 * Implements the Korea Univ. & Anam nighttime vitality layer:
 *   1. 14 overhead fairy string light spans above 참살이길 & 고대앞 pedestrian alleys
 *      (catenary curve wires + warm amber Edison bulbs at 4.8m..5.6m above real ground, 0 colliders).
 *   2. Minju Plaza (민주광장) night busking & cheering practice stage light accents
 *      (crimson & gold overhead festoon lights >= 4.8m + low-profile warm ambient panels, 0 PointLights).
 *   3. 30 campus main pedestrian streetlamp warm glow halos along
 *      정문 · 중앙광장 · 본관 · 인촌기념관 (billboarded soft radial halos).
 *
 * Strict budgets & guarantees:
 *   - Total draw calls: 6 (<= 6)
 *   - PointLight count: 0
 *   - castShadow: false on every mesh
 *   - Daytime (environment.night <= 0.15): visibleDrawCalls === 0
 *   - 140m XZ distance culling on every layer
 *   - All overhead string light heights >= 4.6m above real world.json ground
 *   - Complete, idempotent dispose() releasing every GPU buffer, geometry, material, and scene node
 */
import {
  BoxGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import { createNightCampusMaterials } from './materials.ts';
import type { NightCampusMaterials } from './materials.ts';
import {
  BULB_DROP_M,
  BULB_RADIUS_M,
  CATENARY_SEGMENTS,
  CULL_DISTANCE_M,
  MAX_DRAW_CALLS,
  MINJU_STAGE_SITE,
  MODULE_NAME,
  STREETLAMP_HALO_SITES,
  STRING_LIGHT_SPANS,
  catenaryDip,
  computeNightActivation,
  hashUnit,
  sampleGroundY,
  sampleSpanGroundRange,
  stageLocalToWorld,
} from './sites.ts';
import type { MinjuStageSpec, StreetlampHaloSpec, StringLightSpanSpec } from './sites.ts';

export type NightCampusServices = Pick<Services, 'scene' | 'world'> &
  Partial<Pick<Services, 'environment' | 'camera'>>;

export interface NightCampusOptions {
  /** Override 140m XZ culling distance (metres). */
  readonly cullDistance?: number;
}

export interface WireInstanceRecord {
  readonly cx: number;
  readonly cz: number;
  readonly matrix: Matrix4;
}

export interface BulbInstanceRecord {
  readonly spanId: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly groundY: number;
  readonly clearanceM: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly phase: number;
  readonly matrix: Matrix4;
}

export interface PanelInstanceRecord {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly phase: number;
  readonly matrix: Matrix4;
}

export interface HaloInstanceRecord {
  readonly id: string;
  readonly axisOrZone: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly phase: number;
}

export interface SpanClearanceReport {
  readonly id: string;
  readonly kind: 'alley_string' | 'stage_festoon';
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
  readonly spanLengthM: number;
  readonly anchorY: number;
  readonly maxGroundY: number;
  readonly minWireClearanceM: number;
  readonly maxWireClearanceM: number;
  readonly minBulbBottomClearanceM: number;
  readonly bulbCount: number;
}

export interface NightCampusStats {
  readonly totalDrawCalls: number;
  readonly visibleDrawCalls: number;
  readonly maxDrawCalls: number;
  readonly pointLightCount: number;
  readonly nightActivation: number;
  readonly cullDistanceM: number;
  readonly spanCount: number;
  readonly stageFestoonCount: number;
  readonly activeWireInstances: number;
  readonly activeStringBulbs: number;
  readonly activeStageBulbs: number;
  readonly activeStagePanels: number;
  readonly activeStreetlampHalos: number;
  readonly activeFairyHalos: number;
  readonly disposed: boolean;
}

const UP = new Vector3(0, 1, 0);
const TAU = Math.PI * 2;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function makeSegmentMatrix(p0: Vector3, p1: Vector3, radius: number): Matrix4 {
  const dir = new Vector3().subVectors(p1, p0);
  const len = dir.length();
  const mid = new Vector3().addVectors(p0, p1).multiplyScalar(0.5);
  const quat = new Quaternion();
  if (len > 1e-6) {
    quat.setFromUnitVectors(UP, dir.divideScalar(len));
  }
  return new Matrix4().compose(mid, quat, new Vector3(radius, Math.max(len, 1e-4), radius));
}

export class NightCampusSystem {
  readonly root: Group;
  readonly cullDistanceM: number;

  /** Per-span real-world ground clearance audit records (all 14 alley spans + 3 stage festoons). */
  readonly spanReports: readonly SpanClearanceReport[];

  private readonly services: NightCampusServices;
  private readonly materials: NightCampusMaterials;

  // Strictly 6 InstancedMeshes (totalDrawCalls === 6 <= MAX_DRAW_CALLS)
  private readonly wireMesh: InstancedMesh;
  private readonly stringBulbMesh: InstancedMesh;
  private readonly stageBulbMesh: InstancedMesh;
  private readonly stagePanelMesh: InstancedMesh;
  private readonly streetlampHaloMesh: InstancedMesh;
  private readonly fairyHaloMesh: InstancedMesh;
  private readonly allMeshes: readonly InstancedMesh[];

  // Per-instance colour attributes for TSL node materials
  private readonly stringBulbColorAttr: InstancedBufferAttribute;
  private readonly stageBulbColorAttr: InstancedBufferAttribute;
  private readonly stagePanelColorAttr: InstancedBufferAttribute;
  private readonly streetlampHaloColorAttr: InstancedBufferAttribute;
  private readonly fairyHaloColorAttr: InstancedBufferAttribute;

  // Precomputed immutable world placements
  private readonly wireRecords: readonly WireInstanceRecord[];
  private readonly stringBulbRecords: readonly BulbInstanceRecord[];
  private readonly stageBulbRecords: readonly BulbInstanceRecord[];
  private readonly stagePanelRecords: readonly PanelInstanceRecord[];
  private readonly streetlampHaloRecords: readonly HaloInstanceRecord[];
  private readonly fairyHaloRecords: readonly HaloInstanceRecord[];

  // Reusable scratch transforms (zero per-frame allocations)
  private readonly tmpMat = new Matrix4();
  private readonly tmpPos = new Vector3();
  private readonly tmpScale = new Vector3();
  private readonly tmpQuat = new Quaternion();

  private timeS = 0;
  private lastNightActivation = 0;
  private disposed = false;

  constructor(services: NightCampusServices, options: NightCampusOptions = {}) {
    this.services = services;
    this.cullDistanceM =
      options.cullDistance !== undefined && Number.isFinite(options.cullDistance) && options.cullDistance > 0
        ? options.cullDistance
        : CULL_DISTANCE_M;

    this.root = new Group();
    this.root.name = MODULE_NAME;
    this.root.visible = false;

    this.materials = createNightCampusMaterials();

    const wireRecords: WireInstanceRecord[] = [];
    const stringBulbRecords: BulbInstanceRecord[] = [];
    const stageBulbRecords: BulbInstanceRecord[] = [];
    const stagePanelRecords: PanelInstanceRecord[] = [];
    const streetlampHaloRecords: HaloInstanceRecord[] = [];
    const fairyHaloRecords: HaloInstanceRecord[] = [];
    const spanReports: SpanClearanceReport[] = [];

    // 1. Build 14 Chamsari-gil & Kodae-ap overhead fairy string light spans
    this.buildAlleyStringLights(
      STRING_LIGHT_SPANS,
      wireRecords,
      stringBulbRecords,
      fairyHaloRecords,
      spanReports,
    );

    // 2. Build Minju Plaza night busking / cheering practice stage light accents
    this.buildMinjuPlazaStage(
      MINJU_STAGE_SITE,
      wireRecords,
      stageBulbRecords,
      stagePanelRecords,
      fairyHaloRecords,
      spanReports,
    );

    // 3. Build 30 campus main pedestrian streetlamp warm halos
    this.buildCampusStreetlampHalos(STREETLAMP_HALO_SITES, streetlampHaloRecords);

    this.wireRecords = wireRecords;
    this.stringBulbRecords = stringBulbRecords;
    this.stageBulbRecords = stageBulbRecords;
    this.stagePanelRecords = stagePanelRecords;
    this.streetlampHaloRecords = streetlampHaloRecords;
    this.fairyHaloRecords = fairyHaloRecords;
    this.spanReports = spanReports;

    // Draw Call #1: catenary cables + slim stage festoon poles
    const wireGeo = new CylinderGeometry(1, 1, 1, 5, 1);
    this.wireMesh = this.createInstanced(
      'night_campus.wires_and_poles',
      wireGeo,
      this.materials.wire,
      Math.max(1, wireRecords.length),
      0,
    );

    // Draw Call #2: Chamsari / Kodae-ap warm amber Edison fairy bulbs
    const stringBulbGeo = new SphereGeometry(BULB_RADIUS_M, 8, 6);
    this.stringBulbColorAttr = this.attachColorAttr(stringBulbGeo, Math.max(1, stringBulbRecords.length));
    this.stringBulbMesh = this.createInstanced(
      'night_campus.string_bulbs',
      stringBulbGeo,
      this.materials.stringBulbs.material,
      Math.max(1, stringBulbRecords.length),
      1,
    );

    // Draw Call #3: Minju Plaza crimson & gold stage festoon bulbs
    const stageBulbGeo = new SphereGeometry(BULB_RADIUS_M * 1.08, 8, 6);
    this.stageBulbColorAttr = this.attachColorAttr(stageBulbGeo, Math.max(1, stageBulbRecords.length));
    this.stageBulbMesh = this.createInstanced(
      'night_campus.stage_festoon_bulbs',
      stageBulbGeo,
      this.materials.stageBulbs.material,
      Math.max(1, stageBulbRecords.length),
      1,
    );

    // Draw Call #4: Minju Plaza low-profile warm ambient stage wash panels
    const panelGeo = new BoxGeometry(1, 1, 1);
    this.stagePanelColorAttr = this.attachColorAttr(panelGeo, Math.max(1, stagePanelRecords.length));
    this.stagePanelMesh = this.createInstanced(
      'night_campus.stage_ambient_panels',
      panelGeo,
      this.materials.stagePanels.material,
      Math.max(1, stagePanelRecords.length),
      2,
    );

    // Draw Call #5: Campus main pedestrian axis streetlamp warm glow halos
    const streetlampHaloGeo = new PlaneGeometry(1, 1);
    this.streetlampHaloColorAttr = this.attachColorAttr(
      streetlampHaloGeo,
      Math.max(1, streetlampHaloRecords.length),
    );
    this.streetlampHaloMesh = this.createInstanced(
      'night_campus.streetlamp_halos',
      streetlampHaloGeo,
      this.materials.streetlampHalos.material,
      Math.max(1, streetlampHaloRecords.length),
      3,
    );

    // Draw Call #6: Soft atmospheric warm glow sprites along fairy spans & stage festoon
    const fairyHaloGeo = new PlaneGeometry(1, 1);
    this.fairyHaloColorAttr = this.attachColorAttr(fairyHaloGeo, Math.max(1, fairyHaloRecords.length));
    this.fairyHaloMesh = this.createInstanced(
      'night_campus.fairy_glow_halos',
      fairyHaloGeo,
      this.materials.fairyHalos.material,
      Math.max(1, fairyHaloRecords.length),
      3,
    );

    this.allMeshes = [
      this.wireMesh,
      this.stringBulbMesh,
      this.stageBulbMesh,
      this.stagePanelMesh,
      this.streetlampHaloMesh,
      this.fairyHaloMesh,
    ];

    for (const m of this.allMeshes) {
      this.root.add(m);
    }

    this.services.scene.add(this.root);
    this.update(0);
  }

  private attachColorAttr(geo: CylinderGeometry | SphereGeometry | BoxGeometry | PlaneGeometry, maxCount: number): InstancedBufferAttribute {
    const attr = new InstancedBufferAttribute(new Float32Array(maxCount * 3), 3);
    attr.setUsage(DynamicDrawUsage);
    geo.setAttribute('aColor', attr);
    return attr;
  }

  private createInstanced(
    name: string,
    geometry: CylinderGeometry | SphereGeometry | BoxGeometry | PlaneGeometry,
    material: NightCampusMaterials['wire'] | NightCampusMaterials['stringBulbs']['material'],
    maxCount: number,
    renderOrder: number,
  ): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, maxCount);
    mesh.name = name;
    mesh.count = 0;
    mesh.visible = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = renderOrder;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    return mesh;
  }

  private buildAlleyStringLights(
    spans: readonly StringLightSpanSpec[],
    wireOut: WireInstanceRecord[],
    bulbOut: BulbInstanceRecord[],
    haloOut: HaloInstanceRecord[],
    reportsOut: SpanClearanceReport[],
  ): void {
    const world = this.services.world;

    for (let sIdx = 0; sIdx < spans.length; sIdx++) {
      const sp = spans[sIdx]!;
      const spanLen = Math.hypot(sp.bx - sp.ax, sp.bz - sp.az);
      const { maxGroundY } = sampleSpanGroundRange(world, sp.ax, sp.az, sp.bx, sp.bz, CATENARY_SEGMENTS);
      const anchorY = maxGroundY + sp.anchorClearance;

      let minWireClearance = Infinity;
      let maxWireClearance = -Infinity;
      let minBulbBottomClearance = Infinity;

      // Catenary cable segments
      const midX = (sp.ax + sp.bx) * 0.5;
      const midZ = (sp.az + sp.bz) * 0.5;
      const pPrev = new Vector3();
      const pCurr = new Vector3();

      for (let seg = 0; seg <= CATENARY_SEGMENTS; seg++) {
        const u = seg / CATENARY_SEGMENTS;
        const x = lerp(sp.ax, sp.bx, u);
        const z = lerp(sp.az, sp.bz, u);
        const wireY = anchorY - sp.sag * catenaryDip(u);
        const gY = sampleGroundY(world, x, z);
        const clear = wireY - gY;
        if (clear < minWireClearance) minWireClearance = clear;
        if (clear > maxWireClearance) maxWireClearance = clear;

        pCurr.set(x, wireY, z);
        if (seg > 0) {
          wireOut.push({
            cx: (pPrev.x + pCurr.x) * 0.5,
            cz: (pPrev.z + pCurr.z) * 0.5,
            matrix: makeSegmentMatrix(pPrev, pCurr, 0.014),
          });
        }
        pPrev.copy(pCurr);
      }

      // Warm amber Edison fairy bulbs distributed evenly along interior of span
      for (let b = 0; b < sp.bulbCount; b++) {
        const u = (b + 0.5) / sp.bulbCount;
        const x = lerp(sp.ax, sp.bx, u);
        const z = lerp(sp.az, sp.bz, u);
        const wireY = anchorY - sp.sag * catenaryDip(u);
        const bulbY = wireY - BULB_DROP_M;
        const gY = sampleGroundY(world, x, z);
        const bottomClearance = bulbY - BULB_RADIUS_M - gY;
        if (bottomClearance < minBulbBottomClearance) {
          minBulbBottomClearance = bottomClearance;
        }

        const h = hashUnit(sIdx * 131 + b * 37 + 7);
        // Subtle incandescent amber-gold variation (#ffab40 .. #ffd98a)
        const r = 1.0;
        const g = 0.67 + h * 0.19;
        const bl = 0.24 + h * 0.22;

        const mat = new Matrix4().compose(
          new Vector3(x, bulbY, z),
          new Quaternion(),
          new Vector3(1.0, 1.28, 1.0),
        );

        bulbOut.push({
          spanId: sp.id,
          x,
          y: bulbY,
          z,
          groundY: gY,
          clearanceM: bulbY - gY,
          r,
          g,
          b: bl,
          phase: h * TAU,
          matrix: mat,
        });
      }

      // 3 soft atmospheric warm glow halos per span (left third, midpoint, right third)
      for (let k = 0; k < 3; k++) {
        const u = 0.25 + k * 0.25;
        const x = lerp(sp.ax, sp.bx, u);
        const z = lerp(sp.az, sp.bz, u);
        const y = anchorY - sp.sag * catenaryDip(u) - BULB_DROP_M;
        const h = hashUnit(sIdx * 53 + k * 19);
        haloOut.push({
          id: `${sp.id}_glow_${k}`,
          axisOrZone: sp.zone,
          x,
          y,
          z,
          radius: 1.5 + h * 0.4,
          r: 1.0,
          g: 0.68 + h * 0.12,
          b: 0.26 + h * 0.1,
          phase: h * TAU,
        });
      }

      reportsOut.push({
        id: sp.id,
        kind: 'alley_string',
        ax: sp.ax,
        az: sp.az,
        bx: sp.bx,
        bz: sp.bz,
        spanLengthM: spanLen,
        anchorY,
        maxGroundY,
        minWireClearanceM: minWireClearance,
        maxWireClearanceM: maxWireClearance,
        minBulbBottomClearanceM: minBulbBottomClearance,
        bulbCount: sp.bulbCount,
      });

      void midX;
      void midZ;
    }
  }

  private buildMinjuPlazaStage(
    stage: MinjuStageSpec,
    wireOut: WireInstanceRecord[],
    stageBulbOut: BulbInstanceRecord[],
    panelOut: PanelInstanceRecord[],
    haloOut: HaloInstanceRecord[],
    reportsOut: SpanClearanceReport[],
  ): void {
    const world = this.services.world;
    const poleU = stage.halfW - 0.3; // 3.5m
    const poleV = stage.halfD - 0.3; // 1.9m

    // 4 slender dark-anodized festoon poles at the corners of the open busking area
    const corners: readonly (readonly [number, number])[] = [
      [-poleU, -poleV], // back-left
      [poleU, -poleV], // back-right
      [poleU, poleV], // front-right
      [-poleU, poleV], // front-left
    ];

    const cornerWorld: { x: number; z: number; groundY: number; topY: number }[] = [];
    let stageMaxGroundY = -Infinity;
    for (const [u, v] of corners) {
      const [wx, wz] = stageLocalToWorld(stage, u, v);
      const gy = sampleGroundY(world, wx, wz);
      if (gy > stageMaxGroundY) stageMaxGroundY = gy;
      cornerWorld.push({ x: wx, z: wz, groundY: gy, topY: gy + stage.poleHeight });
    }
    const uniformFestoonAnchorY = stageMaxGroundY + stage.festoonAnchorClearance;

    for (const c of cornerWorld) {
      const poleTopY = Math.max(c.topY, uniformFestoonAnchorY + 0.08);
      const p0 = new Vector3(c.x, c.groundY, c.z);
      const p1 = new Vector3(c.x, poleTopY, c.z);
      wireOut.push({
        cx: c.x,
        cz: c.z,
        matrix: makeSegmentMatrix(p0, p1, 0.042),
      });
    }

    // 3 overhead Korea Univ. crimson & gold festoon spans (rear arch, front arch, diagonal accent)
    const festoonPairs: readonly { readonly id: string; readonly i0: number; readonly i1: number; readonly bulbs: number }[] = [
      { id: 'minju_festoon_rear', i0: 0, i1: 1, bulbs: 10 },
      { id: 'minju_festoon_front', i0: 3, i1: 2, bulbs: 10 },
      { id: 'minju_festoon_cross', i0: 0, i1: 2, bulbs: 10 },
    ];

    for (let fIdx = 0; fIdx < festoonPairs.length; fIdx++) {
      const fp = festoonPairs[fIdx]!;
      const cA = cornerWorld[fp.i0]!;
      const cB = cornerWorld[fp.i1]!;
      const spanLen = Math.hypot(cB.x - cA.x, cB.z - cA.z);
      const { maxGroundY } = sampleSpanGroundRange(world, cA.x, cA.z, cB.x, cB.z, CATENARY_SEGMENTS);
      const anchorY = Math.max(uniformFestoonAnchorY, maxGroundY + stage.festoonAnchorClearance);

      let minWireClearance = Infinity;
      let maxWireClearance = -Infinity;
      let minBulbBottomClearance = Infinity;

      const pPrev = new Vector3();
      const pCurr = new Vector3();
      for (let seg = 0; seg <= CATENARY_SEGMENTS; seg++) {
        const u = seg / CATENARY_SEGMENTS;
        const x = lerp(cA.x, cB.x, u);
        const z = lerp(cA.z, cB.z, u);
        const wireY = anchorY - stage.festoonSag * catenaryDip(u);
        const gy = sampleGroundY(world, x, z);
        const clear = wireY - gy;
        if (clear < minWireClearance) minWireClearance = clear;
        if (clear > maxWireClearance) maxWireClearance = clear;

        pCurr.set(x, wireY, z);
        if (seg > 0) {
          wireOut.push({
            cx: (pPrev.x + pCurr.x) * 0.5,
            cz: (pPrev.z + pCurr.z) * 0.5,
            matrix: makeSegmentMatrix(pPrev, pCurr, 0.013),
          });
        }
        pPrev.copy(pCurr);
      }

      // Alternating Korea Univ. Crimson (#dc2242) & Warm Gold (#ffc247) festoon bulbs
      for (let b = 0; b < fp.bulbs; b++) {
        const u = (b + 0.5) / fp.bulbs;
        const x = lerp(cA.x, cB.x, u);
        const z = lerp(cA.z, cB.z, u);
        const wireY = anchorY - stage.festoonSag * catenaryDip(u);
        const bulbY = wireY - BULB_DROP_M;
        const gy = sampleGroundY(world, x, z);
        const bottomClearance = bulbY - BULB_RADIUS_M * 1.08 - gy;
        if (bottomClearance < minBulbBottomClearance) {
          minBulbBottomClearance = bottomClearance;
        }

        const isCrimson = (b + fIdx) % 2 === 0;
        const r = isCrimson ? 0.96 : 1.0;
        const g = isCrimson ? 0.16 : 0.78;
        const bl = isCrimson ? 0.28 : 0.24;

        stageBulbOut.push({
          spanId: fp.id,
          x,
          y: bulbY,
          z,
          groundY: gy,
          clearanceM: bulbY - gy,
          r,
          g,
          b: bl,
          phase: ((fIdx * 11 + b) / fp.bulbs) * TAU,
          matrix: new Matrix4().compose(
            new Vector3(x, bulbY, z),
            new Quaternion(),
            new Vector3(1.0, 1.22, 1.0),
          ),
        });
      }

      // Soft stage festoon glow halo at midpoint
      const midX = (cA.x + cB.x) * 0.5;
      const midZ = (cA.z + cB.z) * 0.5;
      const midY = anchorY - stage.festoonSag - BULB_DROP_M;
      const isCrimsonTint = fIdx === 0;
      haloOut.push({
        id: `${fp.id}_halo`,
        axisOrZone: 'minju_stage',
        x: midX,
        y: midY,
        z: midZ,
        radius: 1.8,
        r: isCrimsonTint ? 0.95 : 1.0,
        g: isCrimsonTint ? 0.28 : 0.74,
        b: isCrimsonTint ? 0.34 : 0.28,
        phase: fIdx * 1.9,
      });

      reportsOut.push({
        id: fp.id,
        kind: 'stage_festoon',
        ax: cA.x,
        az: cA.z,
        bx: cB.x,
        bz: cB.z,
        spanLengthM: spanLen,
        anchorY,
        maxGroundY,
        minWireClearanceM: minWireClearance,
        maxWireClearanceM: maxWireClearance,
        minBulbBottomClearanceM: minBulbBottomClearance,
        bulbCount: fp.bulbs,
      });
    }

    // 5 low-profile warm ambient architectural wash panels along the rear & side edges of the stage
    const panelSpecs: readonly {
      readonly id: string;
      readonly u: number;
      readonly v: number;
      readonly w: number;
      readonly h: number;
      readonly d: number;
      readonly localYaw: number;
      readonly crimsonAccent: boolean;
    }[] = [
      { id: 'stage_panel_back_l', u: -2.1, v: -1.85, w: 1.7, h: 0.42, d: 0.08, localYaw: 0, crimsonAccent: true },
      { id: 'stage_panel_back_c', u: 0.0, v: -1.85, w: 2.0, h: 0.48, d: 0.08, localYaw: 0, crimsonAccent: false },
      { id: 'stage_panel_back_r', u: 2.1, v: -1.85, w: 1.7, h: 0.42, d: 0.08, localYaw: 0, crimsonAccent: true },
      { id: 'stage_panel_wing_l', u: -3.4, v: -0.35, w: 1.4, h: 0.34, d: 0.08, localYaw: Math.PI * 0.5, crimsonAccent: false },
      { id: 'stage_panel_wing_r', u: 3.4, v: -0.35, w: 1.4, h: 0.34, d: 0.08, localYaw: -Math.PI * 0.5, crimsonAccent: false },
    ];

    for (let i = 0; i < panelSpecs.length; i++) {
      const ps = panelSpecs[i]!;
      const [wx, wz] = stageLocalToWorld(stage, ps.u, ps.v);
      const gy = sampleGroundY(world, wx, wz);
      const py = gy + ps.h * 0.5 + 0.04;
      const quat = new Quaternion().setFromAxisAngle(UP, stage.yaw + ps.localYaw);
      const mat = new Matrix4().compose(new Vector3(wx, py, wz), quat, new Vector3(ps.w, ps.h, ps.d));

      // Tasteful warm amber-gold core panels with restrained KU crimson wing accents
      const r = ps.crimsonAccent ? 0.92 : 1.0;
      const g = ps.crimsonAccent ? 0.22 : 0.72;
      const b = ps.crimsonAccent ? 0.30 : 0.30;

      panelOut.push({
        id: ps.id,
        x: wx,
        y: py,
        z: wz,
        r,
        g,
        b,
        phase: i * 1.15,
        matrix: mat,
      });
    }
  }

  private buildCampusStreetlampHalos(
    sites: readonly StreetlampHaloSpec[],
    haloOut: HaloInstanceRecord[],
  ): void {
    const world = this.services.world;
    for (let i = 0; i < sites.length; i++) {
      const s = sites[i]!;
      const gy = sampleGroundY(world, s.x, s.z);
      const h = hashUnit(i * 67 + 13);
      // Warm tungsten / golden sodium pedestrian streetlamp glow
      const r = 1.0;
      const g = 0.70 + s.warmth * 0.16;
      const b = 0.30 + s.warmth * 0.14;

      haloOut.push({
        id: s.id,
        axisOrZone: s.axis,
        x: s.x,
        y: gy + s.height,
        z: s.z,
        radius: s.radius,
        r,
        g,
        b,
        phase: h * TAU,
      });
    }
  }

  /** Total configured GPU draw calls in this module (always 6 <= MAX_DRAW_CALLS). */
  get totalDrawCalls(): number {
    return this.allMeshes.length;
  }

  /** Active GPU draw calls currently visible this frame (0 during day or when fully culled). */
  get visibleDrawCalls(): number {
    if (this.disposed || !this.root.visible) return 0;
    let count = 0;
    for (const m of this.allMeshes) {
      if (m.visible && m.count > 0) count++;
    }
    return count;
  }

  /** Strictly zero PointLights are ever created by night_campus. */
  get pointLightCount(): number {
    return 0;
  }

  get nightActivation(): number {
    return this.lastNightActivation;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  get activeWireInstances(): number {
    return this.wireMesh.visible ? this.wireMesh.count : 0;
  }

  get activeStringBulbs(): number {
    return this.stringBulbMesh.visible ? this.stringBulbMesh.count : 0;
  }

  get activeStageBulbs(): number {
    return this.stageBulbMesh.visible ? this.stageBulbMesh.count : 0;
  }

  get activeStagePanels(): number {
    return this.stagePanelMesh.visible ? this.stagePanelMesh.count : 0;
  }

  get activeStreetlampHalos(): number {
    return this.streetlampHaloMesh.visible ? this.streetlampHaloMesh.count : 0;
  }

  get activeFairyHalos(): number {
    return this.fairyHaloMesh.visible ? this.fairyHaloMesh.count : 0;
  }

  get stats(): NightCampusStats {
    return {
      totalDrawCalls: this.totalDrawCalls,
      visibleDrawCalls: this.visibleDrawCalls,
      maxDrawCalls: MAX_DRAW_CALLS,
      pointLightCount: this.pointLightCount,
      nightActivation: this.lastNightActivation,
      cullDistanceM: this.cullDistanceM,
      spanCount: STRING_LIGHT_SPANS.length,
      stageFestoonCount: this.spanReports.filter((r) => r.kind === 'stage_festoon').length,
      activeWireInstances: this.activeWireInstances,
      activeStringBulbs: this.activeStringBulbs,
      activeStageBulbs: this.activeStageBulbs,
      activeStagePanels: this.activeStagePanels,
      activeStreetlampHalos: this.activeStreetlampHalos,
      activeFairyHalos: this.activeFairyHalos,
      disposed: this.disposed,
    };
  }

  private hideAll(): void {
    this.root.visible = false;
    for (const m of this.allMeshes) {
      m.count = 0;
      m.visible = false;
    }
    this.materials.wire.opacity = 0;
    this.materials.stringBulbs.intensityUniform.value = 0;
    this.materials.stringBulbs.opacityUniform.value = 0;
    this.materials.stageBulbs.intensityUniform.value = 0;
    this.materials.stageBulbs.opacityUniform.value = 0;
    this.materials.stagePanels.intensityUniform.value = 0;
    this.materials.stagePanels.opacityUniform.value = 0;
    this.materials.streetlampHalos.intensityUniform.value = 0;
    this.materials.streetlampHalos.opacityUniform.value = 0;
    this.materials.fairyHalos.intensityUniform.value = 0;
    this.materials.fairyHalos.opacityUniform.value = 0;
  }

  /**
   * Updates night activation, organic warm shimmer, billboard orientations, and 140m XZ culling.
   */
  update(frameDt: number): void {
    if (this.disposed) return;

    const dt = Number.isFinite(frameDt) && frameDt > 0 ? Math.min(frameDt, 0.25) : 0;
    this.timeS = (this.timeS + dt) % 3600;

    const rawNight = this.services.environment?.night ?? 0;
    const activation = computeNightActivation(rawNight);
    this.lastNightActivation = activation;

    if (activation <= 0) {
      this.hideAll();
      return;
    }

    const cam = this.services.camera;
    const hasCam = Boolean(cam);
    const camX = cam ? cam.position.x : 0;
    const camZ = cam ? cam.position.z : 0;
    const maxR = this.cullDistanceM;
    const maxR2 = maxR * maxR;
    const fadeBand = 24;

    // Gentle dampened atmospheric pulse in rain/night without harsh strobe
    const rain = this.services.environment?.rain ?? 0;
    const rainReflectBoost = 1 + Math.min(1, Math.max(0, rain)) * 0.15;

    this.materials.wire.opacity = activation * 0.92;
    this.materials.stringBulbs.intensityUniform.value = (0.35 + activation * 1.85) * rainReflectBoost;
    this.materials.stringBulbs.opacityUniform.value = activation;

    this.materials.stageBulbs.intensityUniform.value = (0.4 + activation * 1.95) * rainReflectBoost;
    this.materials.stageBulbs.opacityUniform.value = activation;

    this.materials.stagePanels.intensityUniform.value = (0.3 + activation * 1.35) * rainReflectBoost;
    this.materials.stagePanels.opacityUniform.value = activation;

    this.materials.streetlampHalos.intensityUniform.value = 0.6 + activation * 0.85;
    this.materials.streetlampHalos.opacityUniform.value = activation * rainReflectBoost;

    this.materials.fairyHalos.intensityUniform.value = 0.55 + activation * 0.8;
    this.materials.fairyHalos.opacityUniform.value = activation * rainReflectBoost;

    const withinCull = (x: number, z: number): number => {
      if (!hasCam) return 1;
      const dx = x - camX;
      const dz = z - camZ;
      const d2 = dx * dx + dz * dz;
      if (d2 > maxR2) return 0;
      const d = Math.sqrt(d2);
      if (d <= maxR - fadeBand) return 1;
      return Math.max(0, (maxR - d) / fadeBand);
    };

    // 1. Catenary wires & slender stage poles
    let wireCount = 0;
    for (let i = 0; i < this.wireRecords.length; i++) {
      const rec = this.wireRecords[i]!;
      if (withinCull(rec.cx, rec.cz) <= 0) continue;
      this.wireMesh.setMatrixAt(wireCount++, rec.matrix);
    }
    this.wireMesh.count = wireCount;
    this.wireMesh.visible = wireCount > 0;
    if (wireCount > 0) this.wireMesh.instanceMatrix.needsUpdate = true;

    // 2. Chamsari / Kodae-ap warm amber string bulbs
    let strCount = 0;
    const strColors = this.stringBulbColorAttr.array as Float32Array;
    for (let i = 0; i < this.stringBulbRecords.length; i++) {
      const rec = this.stringBulbRecords[i]!;
      const fade = withinCull(rec.x, rec.z);
      if (fade <= 0) continue;
      const shimmer = 0.92 + 0.08 * Math.sin(this.timeS * 1.7 + rec.phase);
      const gain = fade * shimmer;
      this.stringBulbMesh.setMatrixAt(strCount, rec.matrix);
      strColors[strCount * 3] = rec.r * gain;
      strColors[strCount * 3 + 1] = rec.g * gain;
      strColors[strCount * 3 + 2] = rec.b * gain;
      strCount++;
    }
    this.stringBulbMesh.count = strCount;
    this.stringBulbMesh.visible = strCount > 0;
    if (strCount > 0) {
      this.stringBulbMesh.instanceMatrix.needsUpdate = true;
      this.stringBulbColorAttr.needsUpdate = true;
    }

    // 3. Minju Plaza crimson & gold stage festoon bulbs (subtle cheering rhythm shimmer)
    let stgBulbCount = 0;
    const stgBulbColors = this.stageBulbColorAttr.array as Float32Array;
    for (let i = 0; i < this.stageBulbRecords.length; i++) {
      const rec = this.stageBulbRecords[i]!;
      const fade = withinCull(rec.x, rec.z);
      if (fade <= 0) continue;
      const wave = 0.86 + 0.14 * Math.sin(this.timeS * 2.4 + rec.phase);
      const gain = fade * wave;
      this.stageBulbMesh.setMatrixAt(stgBulbCount, rec.matrix);
      stgBulbColors[stgBulbCount * 3] = rec.r * gain;
      stgBulbColors[stgBulbCount * 3 + 1] = rec.g * gain;
      stgBulbColors[stgBulbCount * 3 + 2] = rec.b * gain;
      stgBulbCount++;
    }
    this.stageBulbMesh.count = stgBulbCount;
    this.stageBulbMesh.visible = stgBulbCount > 0;
    if (stgBulbCount > 0) {
      this.stageBulbMesh.instanceMatrix.needsUpdate = true;
      this.stageBulbColorAttr.needsUpdate = true;
    }

    // 4. Minju Plaza warm ambient stage wash panels
    let panelCount = 0;
    const panelColors = this.stagePanelColorAttr.array as Float32Array;
    for (let i = 0; i < this.stagePanelRecords.length; i++) {
      const rec = this.stagePanelRecords[i]!;
      const fade = withinCull(rec.x, rec.z);
      if (fade <= 0) continue;
      const pulse = 0.88 + 0.12 * Math.sin(this.timeS * 1.4 + rec.phase);
      const gain = fade * pulse;
      this.stagePanelMesh.setMatrixAt(panelCount, rec.matrix);
      panelColors[panelCount * 3] = rec.r * gain;
      panelColors[panelCount * 3 + 1] = rec.g * gain;
      panelColors[panelCount * 3 + 2] = rec.b * gain;
      panelCount++;
    }
    this.stagePanelMesh.count = panelCount;
    this.stagePanelMesh.visible = panelCount > 0;
    if (panelCount > 0) {
      this.stagePanelMesh.instanceMatrix.needsUpdate = true;
      this.stagePanelColorAttr.needsUpdate = true;
    }

    // Billboard quaternion (face camera horizontally & vertically)
    if (cam) {
      this.tmpQuat.copy(cam.quaternion);
    } else {
      this.tmpQuat.identity();
    }

    // 5. Campus main pedestrian streetlamp warm glow halos
    this.updateHaloLayer(
      this.streetlampHaloRecords,
      this.streetlampHaloMesh,
      this.streetlampHaloColorAttr,
      withinCull,
      1.1,
    );

    // 6. Soft overhead fairy & stage festoon warm glow halos
    this.updateHaloLayer(
      this.fairyHaloRecords,
      this.fairyHaloMesh,
      this.fairyHaloColorAttr,
      withinCull,
      1.5,
    );

    this.root.visible =
      this.wireMesh.visible ||
      this.stringBulbMesh.visible ||
      this.stageBulbMesh.visible ||
      this.stagePanelMesh.visible ||
      this.streetlampHaloMesh.visible ||
      this.fairyHaloMesh.visible;
  }

  private updateHaloLayer(
    records: readonly HaloInstanceRecord[],
    mesh: InstancedMesh,
    colorAttr: InstancedBufferAttribute,
    withinCull: (x: number, z: number) => number,
    shimmerRate: number,
  ): void {
    const arr = colorAttr.array as Float32Array;
    let count = 0;
    for (let i = 0; i < records.length; i++) {
      const rec = records[i]!;
      const fade = withinCull(rec.x, rec.z);
      if (fade <= 0) continue;

      const shimmer = 0.93 + 0.07 * Math.sin(this.timeS * shimmerRate + rec.phase);
      const gain = fade * shimmer;
      this.tmpPos.set(rec.x, rec.y, rec.z);
      this.tmpScale.set(rec.radius, rec.radius, 1);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      mesh.setMatrixAt(count, this.tmpMat);

      arr[count * 3] = rec.r * gain;
      arr[count * 3 + 1] = rec.g * gain;
      arr[count * 3 + 2] = rec.b * gain;
      count++;
    }
    mesh.count = count;
    mesh.visible = count > 0;
    if (count > 0) {
      mesh.instanceMatrix.needsUpdate = true;
      colorAttr.needsUpdate = true;
    }
  }

  reset(): void {
    if (this.disposed) return;
    this.timeS = 0;
    this.update(0);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.hideAll();
    for (const m of this.allMeshes) {
      m.geometry.dispose();
      m.dispose();
      m.removeFromParent();
    }
    this.materials.dispose();
    this.root.removeFromParent();
  }
}
