export {
  ANAM_12_LANDMARKS,
  PHOTO_CHALLENGE_COUNT,
  PHOTO_COMPLETE_BONUS,
  PHOTO_COMPLETE_KEY,
  PHOTO_COMPLETE_TITLE,
  PHOTO_COUNT_KEY,
  PHOTO_LANDMARK_REWARD,
  PHOTO_MAX_ANGLE_DEG,
  PHOTO_MAX_DISTANCE_M,
  PHOTO_PROGRESS_PREFIX,
  landmarkById,
  photoStampKey,
} from './catalog.ts';
export type { PhotoLandmark, Spot2D } from './catalog.ts';
export { evaluateAllLandmarks, evaluateLandmarkFraming, extractCameraPose } from './framing.ts';
export type { CameraPose, FramingEvaluation, FramingOverride, LandmarkFraming } from './framing.ts';
export { PhotoChallengeController } from './controller.ts';
export type { CaptureSource, PhotoCaptureResult, PhotoChallengeSnapshot } from './controller.ts';
export { PHOTO_CHALLENGE_CSS, PhotoChallengeOverlay } from './toast.ts';
export type { StampToastPayload, ViewfinderHintPayload } from './toast.ts';
export {
  PHOTO_CAPTURE_EVENT_NAMES,
  createModule,
  createPhotoChallenge,
  photoChallengeOf,
} from './module.ts';
export type { PhotoChallengeAPI, PhotoChallengeOptions } from './module.ts';
