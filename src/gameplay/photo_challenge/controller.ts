import { interactionsOf } from '../../actors/hero_interactions/types.ts';
import { cue } from '../../audio/cues.ts';
import type { Services } from '../../contracts/loop.ts';
import type { SaveV1 } from '../../contracts/save.ts';
import type { Game } from '../game.ts';
import { START_MONEY } from '../save.ts';
import {
  ANAM_12_LANDMARKS,
  PHOTO_CHALLENGE_COUNT,
  PHOTO_COMPLETE_BONUS,
  PHOTO_COMPLETE_KEY,
  PHOTO_COMPLETE_TITLE,
  PHOTO_COUNT_KEY,
  PHOTO_LANDMARK_REWARD,
  PHOTO_MAX_ANGLE_DEG,
  PHOTO_MAX_DISTANCE_M,
  photoStampKey,
} from './catalog.ts';
import type { PhotoLandmark } from './catalog.ts';
import { evaluateAllLandmarks, extractCameraPose } from './framing.ts';
import type { FramingEvaluation, FramingOverride, LandmarkFraming } from './framing.ts';
import type { PhotoChallengeOverlay } from './toast.ts';

export type CaptureSource =
  | 'photo_mode'
  | 'phone_camera'
  | 'quick_shutter'
  | 'custom_event'
  | 'shutter_cue'
  | 'api';

export interface PhotoCaptureResult {
  readonly matched: boolean;
  readonly firstTime: boolean;
  readonly completedAll: boolean;
  readonly landmark: PhotoLandmark | null;
  readonly distanceM: number | null;
  readonly angleDeg: number | null;
  readonly collectedCount: number;
  readonly totalCount: number;
  readonly rewardWon: number;
  readonly bonusWon: number;
  readonly title: string | null;
  readonly toastTitle: string | null;
  readonly source: CaptureSource;
}

export interface PhotoChallengeSnapshot {
  readonly collectedCount: number;
  readonly totalCount: number;
  readonly complete: boolean;
  readonly title: string | null;
  readonly collectedIds: readonly string[];
  readonly remainingIds: readonly string[];
  readonly totalEarnedWon: number;
  readonly lastCapture: PhotoCaptureResult | null;
}

const wonKRW = (n: number): string => `₩${n.toLocaleString('ko-KR')}`;

/**
 * Core state machine for the '안암 12경' photo stamp challenge.
 * Syncs bidirectionally with SaveV1.progress['photo12.<id>'] and works both when
 * attached to a live Game instance and when tested standalone against Services + SavePort.
 */
export class PhotoChallengeController {
  readonly #s: Services;
  readonly #overlay: PhotoChallengeOverlay;
  readonly #landmarks: readonly PhotoLandmark[];
  readonly #collected = new Set<string>();
  readonly #listeners = new Set<(result: PhotoCaptureResult) => void>();

  #game: Game | null = null;
  #completePaid = false;
  #lastCapture: PhotoCaptureResult | null = null;
  #standaloneToastId = 91000;
  #currentTick = 0;

  constructor(
    s: Services,
    overlay: PhotoChallengeOverlay,
    landmarks: readonly PhotoLandmark[] = ANAM_12_LANDMARKS,
  ) {
    this.#s = s;
    this.#overlay = overlay;
    this.#landmarks = landmarks;
  }

  get landmarks(): readonly PhotoLandmark[] {
    return this.#landmarks;
  }

  get collectedCount(): number {
    return this.#collected.size;
  }

  get isComplete(): boolean {
    return this.#completePaid || this.#collected.size >= this.#landmarks.length;
  }

  get title(): string | null {
    return this.isComplete ? PHOTO_COMPLETE_TITLE : null;
  }

  hasStamp(id: string): boolean {
    return this.#collected.has(id);
  }

  setTick(tick: number): void {
    this.#currentTick = tick;
  }

  attachGame(g: Game | null): void {
    this.#game = g;
    if (g) {
      // Load persisted stamps from Game state and preserve any stamps captured before attach.
      for (const spot of this.#landmarks) {
        if ((g.g.progress[photoStampKey(spot.id)] ?? 0) > 0) {
          this.#collected.add(spot.id);
        }
      }
      if ((g.g.progress[PHOTO_COMPLETE_KEY] ?? 0) > 0 || this.#collected.size >= this.#landmarks.length) {
        this.#completePaid = true;
      }
      this.syncToProgress(g.g.progress);
    }
  }

  /** Restores stamp & completion flags from a SaveV1.progress record. */
  loadFromProgress(progress: Readonly<Record<string, number>>): void {
    this.#collected.clear();
    for (const spot of this.#landmarks) {
      if ((progress[photoStampKey(spot.id)] ?? 0) > 0) {
        this.#collected.add(spot.id);
      }
    }
    this.#completePaid =
      (progress[PHOTO_COMPLETE_KEY] ?? 0) > 0 ||
      this.#collected.size >= this.#landmarks.length;
  }

  /** Writes current stamp & completion flags into a SaveV1.progress record. */
  syncToProgress(progress: Record<string, number>): void {
    for (const spot of this.#landmarks) {
      const key = photoStampKey(spot.id);
      if (this.#collected.has(spot.id)) {
        progress[key] = 1;
      }
    }
    if (this.#collected.size > 0 || PHOTO_COUNT_KEY in progress) {
      progress[PHOTO_COUNT_KEY] = this.#collected.size;
    }
    if (this.#completePaid) {
      progress[PHOTO_COMPLETE_KEY] = 1;
    }
  }

  #groundY(x: number, z: number): number {
    const w = this.#s.world;
    if (!w) return 0;
    if (typeof w.terrainHeight === 'function') {
      const y = w.terrainHeight(x, z);
      if (Number.isFinite(y)) return y;
    }
    if (typeof w.ground === 'function') {
      const hit = w.ground(x, z, 200);
      if (hit && Number.isFinite(hit.y)) return hit.y;
    }
    return 0;
  }

  /** Evaluates current camera/player framing without recording a stamp or awarding money. */
  preview(override?: FramingOverride): FramingEvaluation {
    const pose = extractCameraPose(this.#s, override);
    return evaluateAllLandmarks(
      pose,
      this.#collected,
      (x, z) => this.#groundY(x, z),
      override?.maxDistanceM ?? PHOTO_MAX_DISTANCE_M,
      override?.maxAngleDeg ?? PHOTO_MAX_ANGLE_DEG,
      this.#landmarks,
    );
  }

  /** Finds the closest landmark (optionally restricting to uncollected ones). */
  nearest(onlyUncollected = false): LandmarkFraming | null {
    const ev = this.preview();
    let best: LandmarkFraming | null = null;
    for (const c of ev.candidates) {
      if (onlyUncollected && this.#collected.has(c.landmark.id)) continue;
      if (!best || c.distanceM < best.distanceM) best = c;
    }
    return best;
  }

  /**
   * Evaluates the current frame as a photo capture.
   * - First capture of a framed landmark: records SaveV1.progress['photo12.<id>'] = 1,
   *   awards ₩1,500, shows KU stamp/receipt toast, and saves progress.
   * - Capturing all 12 landmarks: grants title "안암 포토그래퍼" & ₩10,000 bonus once.
   * - Re-capturing an already recorded landmark: shows info toast without duplicate rewards.
   */
  capture(source: CaptureSource = 'api', override?: FramingOverride): PhotoCaptureResult {
    const ev = this.preview(override);
    interactionsOf(this.#s)?.play('photoPose');
    const match = ev.bestMatch;

    if (!match) {
      const miss: PhotoCaptureResult = {
        matched: false,
        firstTime: false,
        completedAll: false,
        landmark: null,
        distanceM: ev.nearest ? Number(ev.nearest.distanceM.toFixed(2)) : null,
        angleDeg: ev.nearest ? Number(ev.nearest.angleDeg.toFixed(2)) : null,
        collectedCount: this.#collected.size,
        totalCount: this.#landmarks.length,
        rewardWon: 0,
        bonusWon: 0,
        title: this.title,
        toastTitle: null,
        source,
      };
      this.#lastCapture = miss;
      return miss;
    }

    const landmark = match.landmark;
    const firstTime = !this.#collected.has(landmark.id);
    let rewardWon = 0;
    let bonusWon = 0;
    let completedAll = false;

    if (firstTime) {
      this.#collected.add(landmark.id);
      rewardWon = PHOTO_LANDMARK_REWARD;
      this.#awardMoney(rewardWon, 'photo12_stamp');

      if (this.#collected.size === this.#landmarks.length && !this.#completePaid) {
        this.#completePaid = true;
        completedAll = true;
        bonusWon = PHOTO_COMPLETE_BONUS;
        this.#awardMoney(bonusWon, 'photo12_complete');
      }

      this.#persistProgress();
    }

    const count = this.#collected.size;
    const total = this.#landmarks.length;
    const toastTitle = firstTime
      ? `안암 12경 [${count}/${total}] · ${landmark.shortName} 기록 완료 +${wonKRW(rewardWon)}`
      : `안암 12경 [${count}/${total}] · ${landmark.shortName} (이미 기록됨)`;

    if (firstTime) {
      cue('stamp', count);
      cue('money', rewardWon);
      if (completedAll) cue('receipt', PHOTO_CHALLENGE_COUNT);
      this.#pushHudToast(toastTitle, landmark.hint, 'good', 5.5);
      if (completedAll) {
        this.#pushHudToast(
          `칭호 "${PHOTO_COMPLETE_TITLE}" 획득! +${wonKRW(bonusWon)}`,
          `안암 12경 모든 명소를 촬영 완료했습니다! 완주 보너스 ${wonKRW(bonusWon)} 지급.`,
          'good',
          7.0,
        );
      }
    } else {
      this.#pushHudToast(
        toastTitle,
        `이미 스탬프가 기록된 명소입니다. (${count}/${total})`,
        'info',
        3.5,
      );
    }

    this.#overlay.showStamp({
      landmark,
      collectedCount: count,
      totalCount: total,
      firstTime,
      completedAll,
      rewardWon,
      bonusWon,
      headline: toastTitle,
    });

    const result: PhotoCaptureResult = {
      matched: true,
      firstTime,
      completedAll,
      landmark,
      distanceM: Number(match.distanceM.toFixed(2)),
      angleDeg: Number(match.angleDeg.toFixed(2)),
      collectedCount: count,
      totalCount: total,
      rewardWon,
      bonusWon,
      title: this.title,
      toastTitle,
      source,
    };

    this.#lastCapture = result;
    for (const listener of this.#listeners) listener(result);

    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent('ku:photo-challenge-stamp', { detail: result }));
      } catch {
        /* ignore non-standard window environments */
      }
    }

    return result;
  }

  onStamp(listener: (result: PhotoCaptureResult) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  snapshot(): PhotoChallengeSnapshot {
    const collectedIds: string[] = [];
    const remainingIds: string[] = [];
    for (const spot of this.#landmarks) {
      if (this.#collected.has(spot.id)) collectedIds.push(spot.id);
      else remainingIds.push(spot.id);
    }
    const totalEarnedWon =
      collectedIds.length * PHOTO_LANDMARK_REWARD + (this.#completePaid ? PHOTO_COMPLETE_BONUS : 0);

    return {
      collectedCount: collectedIds.length,
      totalCount: this.#landmarks.length,
      complete: this.isComplete,
      title: this.title,
      collectedIds,
      remainingIds,
      totalEarnedWon,
      lastCapture: this.#lastCapture,
    };
  }

  reset(): void {
    this.#game = null;
    this.#collected.clear();
    this.#completePaid = false;
    this.#lastCapture = null;
    this.#overlay.clear();
    const saved = this.#s.save.read();
    if (saved.status === 'ok') {
      this.loadFromProgress(saved.save.progress);
    }
  }

  dispose(): void {
    this.#listeners.clear();
    this.#game = null;
    this.#collected.clear();
    this.#completePaid = false;
    this.#lastCapture = null;
  }

  #awardMoney(amount: number, reason: string): void {
    if (amount <= 0) return;
    if (this.#game) {
      this.#game.pay(amount, reason);
      this.#s.hud.money = this.#game.g.money;
      return;
    }
    this.#s.hud.money = Math.max(0, Math.round(this.#s.hud.money + amount));
    this.#s.events.emit('money.changed', {
      delta: amount,
      balance: this.#s.hud.money,
      reason,
    });
  }

  #pushHudToast(title: string, body: string, tone: 'good' | 'bad' | 'info', seconds: number): void {
    if (this.#game) {
      this.#game.voice.toast(title, body, tone, seconds);
      return;
    }
    this.#s.hud.toasts.push({
      id: this.#standaloneToastId++,
      title,
      body,
      tone,
      untilTick: this.#currentTick + Math.round(seconds * 60),
    });
    if (this.#s.hud.toasts.length > 3) {
      this.#s.hud.toasts.shift();
    }
  }

  #persistProgress(): void {
    if (this.#game) {
      this.syncToProgress(this.#game.g.progress);
      this.#game.save();
      return;
    }

    const existing = this.#s.save.read();
    const me = this.#s.entities.get(this.#s.entities.playerId);
    const base: SaveV1 =
      existing.status === 'ok'
        ? structuredClone(existing.save)
        : {
            version: 1,
            seed: 0,
            savedAt: new Date().toISOString(),
            clockMinutes: this.#s.environment?.clockMinutes ?? 1030,
            player: {
              position: me ? { ...me.position } : { x: 0, y: 0, z: 0 },
              yaw: me?.yaw ?? 0,
              health: me ? Math.max(1, Math.min(100, Math.round(me.health))) : 100,
              money: Math.max(START_MONEY, Math.round(this.#s.hud.money)),
              credits: Math.max(0, Math.round(this.#s.hud.credits)),
              warningPoints: 0,
            },
            missions: {},
            collectibles: [],
            unlockedRespawns: [],
            progress: {},
          };

    this.syncToProgress(base.progress);
    base.player.money = Math.max(base.player.money, Math.round(this.#s.hud.money));
    base.savedAt = new Date().toISOString();
    this.#s.save.write(base);
  }
}
