import { cue, onCue } from '../../audio/cues.ts';
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import type { Vec3 } from '../../contracts/math.ts';
import { Photo } from '../../ui/photo.ts';
import { PhotoModeController } from '../../ui/phone_apps/photo_mode.ts';
import { Game } from '../game.ts';
import type { PhotoLandmark } from './catalog.ts';
import { PhotoChallengeController } from './controller.ts';
import type { CaptureSource, PhotoCaptureResult, PhotoChallengeSnapshot } from './controller.ts';
import type { FramingEvaluation, FramingOverride, LandmarkFraming } from './framing.ts';
import { PhotoChallengeOverlay } from './toast.ts';

/**
 * Notes the running Game instance per Services on its first tick (matching dynamic_events,
 * ku_activities, and npc_interactions) so src/gameplay core files remain untouched.
 */
const games = new WeakMap<Services, Game>();
let notingGames = false;
function noteGames(): void {
  if (notingGames) return;
  notingGames = true;
  const prev = Game.prototype.script;
  Game.prototype.script = function (this: Game, c): void {
    if (games.get(this.s) !== this) games.set(this.s, this);
    prev.call(this, c);
  };
}

/**
 * Non-invasive, ref-counted prototype hooks for existing camera modules
 * (`PhotoModeController.prototype.requestCapture` and `Photo.prototype.take`)
 * so `src/ui/phone_apps/photo_mode.ts` and `src/ui/photo.ts` remain completely unmodified.
 * Original prototype methods are restored automatically when the last listener unregisters.
 */
type CaptureHookListener = (source: CaptureSource) => void;
const photoModeListeners = new Set<CaptureHookListener>();
const phoneCamListeners = new Set<CaptureHookListener>();
let origRequestCapture: PhotoModeController['requestCapture'] | null = null;
let origPhotoTake: Photo['take'] | null = null;

function registerCameraHooks(listener: CaptureHookListener): () => void {
  if (photoModeListeners.size === 0) {
    origRequestCapture = PhotoModeController.prototype.requestCapture;
    const base = origRequestCapture;
    PhotoModeController.prototype.requestCapture = function (this: PhotoModeController): boolean {
      const ok = base.call(this);
      if (ok) {
        for (const fn of photoModeListeners) fn('photo_mode');
      }
      return ok;
    };
  }
  photoModeListeners.add(listener);

  if (phoneCamListeners.size === 0) {
    origPhotoTake = Photo.prototype.take;
    const base = origPhotoTake;
    Photo.prototype.take = function (this: Photo): void {
      base.call(this);
      for (const fn of phoneCamListeners) fn('phone_camera');
    };
  }
  phoneCamListeners.add(listener);

  return () => {
    photoModeListeners.delete(listener);
    if (photoModeListeners.size === 0 && origRequestCapture) {
      PhotoModeController.prototype.requestCapture = origRequestCapture;
      origRequestCapture = null;
    }
    phoneCamListeners.delete(listener);
    if (phoneCamListeners.size === 0 && origPhotoTake) {
      Photo.prototype.take = origPhotoTake;
      origPhotoTake = null;
    }
  };
}

const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!target || typeof target !== 'object') return false;
  const tag = (target as { tagName?: string }).tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean((target as { isContentEditable?: boolean }).isContentEditable);
};

const isVec3 = (v: unknown): v is Vec3 =>
  Boolean(
    v &&
      typeof v === 'object' &&
      typeof (v as Vec3).x === 'number' &&
      typeof (v as Vec3).y === 'number' &&
      typeof (v as Vec3).z === 'number',
  );

function parseCustomEventOverride(detail: unknown): FramingOverride | undefined {
  if (!detail || typeof detail !== 'object') return undefined;
  const d = detail as Record<string, unknown>;
  const cameraPosition = isVec3(d.cameraPosition) ? d.cameraPosition : undefined;
  const cameraForward = isVec3(d.cameraForward) ? d.cameraForward : undefined;
  const maxDistanceM = typeof d.maxDistanceM === 'number' ? d.maxDistanceM : undefined;
  const maxAngleDeg = typeof d.maxAngleDeg === 'number' ? d.maxAngleDeg : undefined;
  if (!cameraPosition && !cameraForward && maxDistanceM === undefined && maxAngleDeg === undefined) {
    return undefined;
  }
  return { cameraPosition, cameraForward, maxDistanceM, maxAngleDeg };
}

export const PHOTO_CAPTURE_EVENT_NAMES = [
  'ku:photo-captured',
  'photo_mode:capture',
  'photo_challenge:capture',
] as const;

export interface PhotoChallengeOptions {
  readonly headless?: boolean;
}

export interface PhotoChallengeAPI {
  readonly moduleName: 'photo_challenge';
  readonly landmarks: readonly PhotoLandmark[];
  preview(override?: FramingOverride): FramingEvaluation;
  capture(source?: CaptureSource, override?: FramingOverride): PhotoCaptureResult;
  snapshot(): PhotoChallengeSnapshot;
  hasStamp(id: string): boolean;
  nearest(onlyUncollected?: boolean): LandmarkFraming | null;
  onStamp(listener: (result: PhotoCaptureResult) => void): () => void;
}

declare global {
  interface Window {
    __photoChallenge?: PhotoChallengeAPI;
  }
}

const apis = new WeakMap<Services, PhotoChallengeAPI>();
/** Accessor for tests and tooling to inspect the running photo_challenge module. */
export const photoChallengeOf = (s: Services): PhotoChallengeAPI | null => apis.get(s) ?? null;

/**
 * Independent GameModule 'photo_challenge' ('안암 12경' 포토 스탬프 챌린지):
 * - Non-invasively hooks PhotoModeController.requestCapture, Photo.take, audio 'shutter' cue,
 *   window custom events ('ku:photo-captured' / 'photo_mode:capture' / 'photo_challenge:capture'),
 *   and on-foot quick-shutter keys (P when framing a landmark, Shift+P / F9 anytime).
 * - Exposes global inspection/capture API on `window.__photoChallenge`.
 * - Records stamps in SaveV1.progress['photo12.<id>'] with ₩1,500 reward per landmark
 *   and ₩10,000 completion bonus + "안암 포토그래퍼" title at 12/12.
 */
export function createPhotoChallenge(s: Services, options: PhotoChallengeOptions = {}): GameModule {
  noteGames();
  const headless = options.headless ?? false;
  const overlay = new PhotoChallengeOverlay(s, headless);
  const controller = new PhotoChallengeController(s, overlay);

  let game: Game | null = null;
  let disposed = false;
  let unhookCameras: (() => void) | null = null;
  let unhookCue: (() => void) | null = null;
  let suppressShutterTicks = 0;
  let emittingOwnShutter = false;
  let hintTimerS = 0;
  const offWindow: (() => void)[] = [];

  const api: PhotoChallengeAPI = {
    moduleName: 'photo_challenge',
    get landmarks() {
      return controller.landmarks;
    },
    preview: (override) => controller.preview(override),
    capture: (source = 'api', override) => controller.capture(source, override),
    snapshot: () => controller.snapshot(),
    hasStamp: (id) => controller.hasStamp(id),
    nearest: (onlyUncollected = false) => controller.nearest(onlyUncollected),
    onStamp: (listener) => controller.onStamp(listener),
  };

  const isPhotoModeDomActive = (): boolean =>
    typeof document !== 'undefined' &&
    Boolean(document.getElementById('ui')?.classList.contains('pa-photo-active'));

  const fireQuickShutter = (): PhotoCaptureResult => {
    emittingOwnShutter = true;
    try {
      cue('shutter');
    } finally {
      emittingOwnShutter = false;
    }
    overlay.triggerFlash();
    return controller.capture('quick_shutter');
  };

  const bindWindowEvents = (): void => {
    if (typeof window === 'undefined' || offWindow.length > 0) return;

    for (const eventName of PHOTO_CAPTURE_EVENT_NAMES) {
      const onCustom = (ev: Event): void => {
        if (disposed) return;
        const detail = (ev as CustomEvent<unknown>).detail;
        controller.capture('custom_event', parseCustomEventOverride(detail));
      };
      window.addEventListener(eventName, onCustom);
      offWindow.push(() => {
        window.removeEventListener(eventName, onCustom);
      });
    }

    const onKeyDown = (e: KeyboardEvent): void => {
      if (disposed || e.repeat || isTypingTarget(e.target)) return;
      // When Photo Mode is open, PhotoModeController.requestCapture handles Space / shutter clicks.
      if (isPhotoModeDomActive()) return;
      if (s.hud.screen !== 'playing') return;

      if (e.code === 'F9' || (e.code === 'KeyP' && e.shiftKey)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        fireQuickShutter();
        return;
      }

      if (e.code === 'KeyP') {
        const ev = controller.preview();
        if (ev.bestMatch !== null) {
          e.preventDefault();
          e.stopImmediatePropagation();
          fireQuickShutter();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    offWindow.push(() => {
      window.removeEventListener('keydown', onKeyDown, true);
    });
  };

  return {
    name: 'photo_challenge',
    async init() {
      disposed = false;
      const saved = s.save.read();
      if (saved.status === 'ok') {
        controller.loadFromProgress(saved.save.progress);
      }

      unhookCameras = registerCameraHooks((source) => {
        if (disposed) return;
        // Camera modules emit 'shutter' either in a microtask or on the next render frame, so suppress across a few ticks.
        suppressShutterTicks = 4;
        controller.capture(source);
      });

      unhookCue = onCue((c) => {
        if (disposed || c !== 'shutter' || emittingOwnShutter) return;
        if (suppressShutterTicks > 0) {
          suppressShutterTicks = 0;
          return;
        }
        controller.capture('shutter_cue');
      });

      bindWindowEvents();
      apis.set(s, api);
      if (typeof window !== 'undefined') {
        window.__photoChallenge = api;
      }
    },
    tick: {
      script({ tick }) {
        if (disposed) return;
        if (suppressShutterTicks > 0) suppressShutterTicks--;
        controller.setTick(tick);
        const g = games.get(s) ?? null;
        if (g && g !== game) {
          game = g;
          controller.attachGame(g);
        }
      },
    },
    frame: {
      ui({ frameDt }) {
        if (disposed) return;
        overlay.frame(frameDt);

        const activePhoto = isPhotoModeDomActive();
        const showHint = activePhoto || s.hud.screen === 'playing';
        if (!showHint) {
          hintTimerS = 0;
          overlay.updateHint(null);
          return;
        }
        hintTimerS -= frameDt;
        if (hintTimerS > 0 && !activePhoto) return;
        hintTimerS = 0.2;
        const ev = controller.preview();
        if (ev.bestMatch) {
          overlay.updateHint({
            landmark: ev.bestMatch.landmark,
            distanceM: ev.bestMatch.distanceM,
            collected: controller.hasStamp(ev.bestMatch.landmark.id),
            collectedCount: controller.collectedCount,
          });
        } else {
          overlay.updateHint(null);
        }
      },
    },
    reset() {
      if (disposed) return;
      game = null;
      suppressShutterTicks = 0;
      controller.reset();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unhookCameras?.();
      unhookCameras = null;
      unhookCue?.();
      unhookCue = null;
      for (const off of offWindow.splice(0)) off();
      suppressShutterTicks = 0;
      game = null;
      controller.dispose();
      overlay.dispose();
      apis.delete(s);
      if (typeof window !== 'undefined' && window.__photoChallenge === api) {
        delete window.__photoChallenge;
      }
    },
  };
}

export const createModule: ModuleFactory = (s) => createPhotoChallenge(s);
