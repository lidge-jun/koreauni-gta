import { Vector3 } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { Vec3 } from '../../contracts/math.ts';
import {
  ANAM_12_LANDMARKS,
  PHOTO_MAX_ANGLE_DEG,
  PHOTO_MAX_DISTANCE_M,
} from './catalog.ts';
import type { PhotoLandmark } from './catalog.ts';

const RAD_TO_DEG = 180 / Math.PI;
const tmpDir = new Vector3();

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export interface CameraPose {
  readonly position: Vec3;
  readonly forward: Vec3;
}

export interface FramingOverride {
  readonly cameraPosition?: Vec3;
  readonly cameraForward?: Vec3;
  readonly maxDistanceM?: number;
  readonly maxAngleDeg?: number;
}

export interface LandmarkFraming {
  readonly landmark: PhotoLandmark;
  readonly distanceM: number;
  readonly angleDeg: number;
  readonly pitchDeg: number;
  readonly inRange: boolean;
  readonly inAngle: boolean;
  readonly inFrame: boolean;
}

export interface FramingEvaluation {
  readonly pose: CameraPose;
  readonly candidates: readonly LandmarkFraming[];
  /** Best matched landmark inside distance & angle thresholds (prefers uncollected, then smallest angle). */
  readonly bestMatch: LandmarkFraming | null;
  /** Best matched uncollected landmark inside distance & angle thresholds. */
  readonly bestUncollected: LandmarkFraming | null;
  /** Geographically closest landmark regardless of framing angle. */
  readonly nearest: LandmarkFraming | null;
}

function normalize3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  if (!Number.isFinite(len) || len < 1e-6) return { x: 0, y: 0, z: -1 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/**
 * Extracts the current world-space camera position & unit forward vector from Services,
 * allowing optional overrides from custom capture events or tests.
 */
export function extractCameraPose(s: Services, override?: FramingOverride): CameraPose {
  const cam = s.camera;
  const me = s.entities.get(s.entities.playerId);

  const position: Vec3 = override?.cameraPosition
    ? { x: override.cameraPosition.x, y: override.cameraPosition.y, z: override.cameraPosition.z }
    : cam
      ? { x: cam.position.x, y: cam.position.y, z: cam.position.z }
      : me
        ? { x: me.position.x, y: me.position.y + 1.55, z: me.position.z }
        : { x: 0, y: 1.55, z: 0 };

  if (override?.cameraForward) {
    return { position, forward: normalize3(override.cameraForward) };
  }

  if (cam && typeof cam.getWorldDirection === 'function') {
    if (typeof cam.updateMatrixWorld === 'function') cam.updateMatrixWorld(true);
    cam.getWorldDirection(tmpDir);
    const len = Math.hypot(tmpDir.x, tmpDir.y, tmpDir.z);
    if (Number.isFinite(len) && len > 1e-5) {
      return {
        position,
        forward: { x: tmpDir.x / len, y: tmpDir.y / len, z: tmpDir.z / len },
      };
    }
  }

  // Fallback to player facing direction if camera matrix is unavailable.
  const yaw = me?.yaw ?? 0;
  return {
    position,
    forward: { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) },
  };
}

/**
 * Evaluates whether a single landmark is within horizontal distance (`<= maxDistanceM`)
 * and camera frontal cone (`±maxAngleDeg` horizontal bearing and vertical column pitch).
 */
export function evaluateLandmarkFraming(
  pose: CameraPose,
  landmark: PhotoLandmark,
  groundY: number,
  maxDistanceM = PHOTO_MAX_DISTANCE_M,
  maxAngleDeg = PHOTO_MAX_ANGLE_DEG,
): LandmarkFraming {
  const dx = landmark.at[0] - pose.position.x;
  const dz = landmark.at[1] - pose.position.z;
  const distanceM = Math.hypot(dx, dz);

  const fwdHoriz = Math.hypot(pose.forward.x, pose.forward.z);
  let angleDeg: number;
  if (distanceM < 0.5) {
    angleDeg = 0;
  } else if (fwdHoriz < 1e-4) {
    angleDeg = 90;
  } else {
    const dot = clamp((pose.forward.x * dx + pose.forward.z * dz) / (fwdHoriz * distanceM), -1, 1);
    angleDeg = Math.acos(dot) * RAD_TO_DEG;
  }

  // Vertical pitch check against the landmark's physical vertical span [groundY, groundY + columnHeight].
  const camPitch = Math.atan2(pose.forward.y, Math.max(1e-5, fwdHoriz));
  const horizForPitch = Math.max(1.0, distanceM);
  const minElev = Math.atan2(groundY - pose.position.y, horizForPitch);
  const maxElev = Math.atan2(groundY + Math.max(2.0, landmark.columnHeight) - pose.position.y, horizForPitch);
  let pitchRad = 0;
  if (camPitch < minElev) pitchRad = minElev - camPitch;
  else if (camPitch > maxElev) pitchRad = camPitch - maxElev;
  const pitchDeg = pitchRad * RAD_TO_DEG;

  const inRange = distanceM <= maxDistanceM;
  const inAngle = angleDeg <= maxAngleDeg && pitchDeg <= maxAngleDeg;
  const inFrame = inRange && inAngle;

  return {
    landmark,
    distanceM,
    angleDeg,
    pitchDeg,
    inRange,
    inAngle,
    inFrame,
  };
}

/**
 * Evaluates all 12 landmarks against a camera pose and selects the optimal framed landmark.
 * Priority when multiple landmarks are simultaneously framed:
 *   1) Uncollected landmarks before already-collected landmarks
 *   2) Smaller horizontal framing angle (more centered in viewfinder)
 *   3) Shorter distance to the landmark
 */
export function evaluateAllLandmarks(
  pose: CameraPose,
  collectedIds: ReadonlySet<string>,
  groundYOf: (x: number, z: number) => number,
  maxDistanceM = PHOTO_MAX_DISTANCE_M,
  maxAngleDeg = PHOTO_MAX_ANGLE_DEG,
  landmarks: readonly PhotoLandmark[] = ANAM_12_LANDMARKS,
): FramingEvaluation {
  const candidates: LandmarkFraming[] = [];
  let nearest: LandmarkFraming | null = null;

  for (const landmark of landmarks) {
    const groundY = groundYOf(landmark.at[0], landmark.at[1]);
    const evalItem = evaluateLandmarkFraming(pose, landmark, groundY, maxDistanceM, maxAngleDeg);
    candidates.push(evalItem);
    if (!nearest || evalItem.distanceM < nearest.distanceM) {
      nearest = evalItem;
    }
  }

  const inFrame = candidates.filter((c) => c.inFrame);
  const rank = (a: LandmarkFraming, b: LandmarkFraming): number => {
    const aCol = collectedIds.has(a.landmark.id) ? 1 : 0;
    const bCol = collectedIds.has(b.landmark.id) ? 1 : 0;
    if (aCol !== bCol) return aCol - bCol;
    if (Math.abs(a.angleDeg - b.angleDeg) > 0.25) return a.angleDeg - b.angleDeg;
    return a.distanceM - b.distanceM;
  };
  inFrame.sort(rank);

  const bestMatch = inFrame[0] ?? null;
  const bestUncollected = inFrame.find((c) => !collectedIds.has(c.landmark.id)) ?? null;

  return {
    pose,
    candidates,
    bestMatch,
    bestUncollected,
    nearest,
  };
}
