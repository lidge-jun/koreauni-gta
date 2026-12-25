import {
  BufferGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  PlaneGeometry,
} from 'three/webgpu';
import {
  MAX_OBJECTIVE_BEACONS,
  MAX_ROUTE_CHEVRONS,
  RING_DIAMETER_M,
  SHAFT_BOTTOM_RADIUS_M,
  SHAFT_HEIGHT_M,
  SHAFT_TOP_RADIUS_M,
} from './config.ts';

export interface RingGeometryPack {
  readonly geometry: PlaneGeometry;
  readonly fadeAttr: InstancedBufferAttribute;
}

export interface ShaftGeometryPack {
  readonly geometry: CylinderGeometry;
  readonly fadeAttr: InstancedBufferAttribute;
}

export interface ChevronGeometryPack {
  readonly geometry: BufferGeometry;
  readonly chevronAttr: InstancedBufferAttribute;
}

/**
 * Ground-aligned quad for the KU Crimson + Ivory Gold dual pulse ring.
 * Lies on the XZ plane with +Y normal; per-instance `aFade` drives proximity fadeout.
 */
export function buildRingGeometry(maxBeacons = MAX_OBJECTIVE_BEACONS): RingGeometryPack {
  const geometry = new PlaneGeometry(RING_DIAMETER_M, RING_DIAMETER_M, 1, 1);
  geometry.rotateX(-Math.PI / 2);

  const fadeArray = new Float32Array(maxBeacons);
  const fadeAttr = new InstancedBufferAttribute(fadeArray, 1);
  fadeAttr.setUsage(DynamicDrawUsage);
  geometry.setAttribute('aFade', fadeAttr);

  return { geometry, fadeAttr };
}

/**
 * Open-ended tapered 18m vertical light column with base anchored at y = 0 and top at y = 18m.
 * Per-instance `aFade` drives proximity fadeout within 8m.
 */
export function buildShaftGeometry(maxBeacons = MAX_OBJECTIVE_BEACONS): ShaftGeometryPack {
  const geometry = new CylinderGeometry(
    SHAFT_TOP_RADIUS_M,
    SHAFT_BOTTOM_RADIUS_M,
    SHAFT_HEIGHT_M,
    24,
    1,
    true,
  );
  geometry.translate(0, SHAFT_HEIGHT_M * 0.5, 0);

  const fadeArray = new Float32Array(maxBeacons);
  const fadeAttr = new InstancedBufferAttribute(fadeArray, 1);
  fadeAttr.setUsage(DynamicDrawUsage);
  geometry.setAttribute('aFade', fadeAttr);

  return { geometry, fadeAttr };
}

/**
 * Flat ground-hugging chevron (`>`) arrow geometry lying on the XZ plane, pointing toward `-Z`
 * (matching `src/contracts/math.ts` forward/yaw convention).
 *
 * 6 vertices, 4 triangles, constant perpendicular arm thickness (0.311m), width 1.60m, length 1.02m.
 * UV.x: 0 at center spine -> 1 at outer wing tips.
 * UV.y: 0 at trailing edge -> 1 at leading edge.
 */
export function buildChevronGeometry(maxChevrons = MAX_ROUTE_CHEVRONS): ChevronGeometryPack {
  // Vertices in local XZ plane (pointing along -Z, normal +Y):
  // 0: T_out (front tip)
  // 1: T_in  (inner notch)
  // 2: L_out (left wing outer tail)
  // 3: L_in  (left wing inner tail)
  // 4: R_out (right wing outer tail)
  // 5: R_in  (right wing inner tail)
  const positions = new Float32Array([
    0.0, 0.0, -0.55,
    0.0, 0.0, -0.11,
    -0.80, 0.0, 0.25,
    -0.58, 0.0, 0.47,
    0.80, 0.0, 0.25,
    0.58, 0.0, 0.47,
  ]);

  const normals = new Float32Array([
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
  ]);

  const uvs = new Float32Array([
    0.0, 1.0, // T_out (spine, leading)
    0.0, 0.0, // T_in  (spine, trailing)
    1.0, 1.0, // L_out (wing, leading)
    1.0, 0.0, // L_in  (wing, trailing)
    1.0, 1.0, // R_out (wing, leading)
    1.0, 0.0, // R_in  (wing, trailing)
  ]);

  // Counter-clockwise when viewed from +Y.
  const indices = [
    0, 2, 3,
    0, 3, 1,
    0, 1, 5,
    0, 5, 4,
  ];

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  // Per-instance [phase (0..1), alpha (0..1)] for sequential traveling pulse wave.
  const chevronArray = new Float32Array(maxChevrons * 2);
  const chevronAttr = new InstancedBufferAttribute(chevronArray, 2);
  chevronAttr.setUsage(DynamicDrawUsage);
  geometry.setAttribute('aChevron', chevronAttr);

  return { geometry, chevronAttr };
}
