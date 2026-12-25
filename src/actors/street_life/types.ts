import type { EntityId } from '../../contracts/entity.ts';
import type { Vec3 } from '../../contracts/math.ts';

/** Affinity level for campus cat Beojji (0..5). */
export const BEOJJI_MAX_AFFINITY = 5;
/** Affinity level from which Beojji follows the player as a companion. */
export const BEOJJI_FOLLOW_AFFINITY = 2;
/** SaveV1.progress key storing Beojji's affinity level (0..5). */
export const BEOJJI_SAVE_KEY = 'cat.beojji';
/** SaveV1.progress key storing Beojji's total treat count. */
export const BEOJJI_SNACK_SAVE_KEY = 'cat.beojji.snacks';

/** Default sunny campus plaza home spot for Beojji (outside Main Gate / Central Plaza). */
export const BEOJJI_HOME: Readonly<{ x: number; z: number }> = { x: -30, z: -24 };

export type BeojjiMode = 'idle' | 'happy' | 'follow' | 'sit_purr' | 'evade';
export type BeojjiAction = 'pet' | 'snack';

export type SchedulePeriod = 'morning_rush' | 'lunch_parade' | 'evening_life' | 'normal';
export type DistrictZone = 'campus' | 'chamsari' | 'beophu' | 'ogeori' | 'hospital' | 'other';

export type ReactionKind = 'collision' | 'downed' | 'hydrant' | 'horn_dodge';

export interface SpeechBubble {
  readonly key: string;
  readonly entityId: EntityId;
  readonly speaker: string | null;
  readonly text: string;
  readonly tag: 'beojji' | 'schedule' | 'reaction';
  readonly yOffset: number;
  remainingS: number;
}

export interface StreetLifeOptions {
  /** Override Beojji's home position (useful in tests on synthetic maps). */
  readonly beojjiHome?: Readonly<{ x: number; z: number }>;
  /** Override Beojji's interaction cooldown in seconds (default 1.2s). */
  readonly beojjiCooldownS?: number;
  /** Disable 3D scene/DOM views when running purely headless logic tests. */
  readonly headless?: boolean;
}

export interface StreetLifeStats {
  readonly lastTickMs: number;
  readonly lastFrameMs: number;
  readonly activeBubbles: number;
  readonly activeReactions: number;
  readonly schedulePeds: number;
}

const TAU = Math.PI * 2;

export function wrapAngle(a: number): number {
  const d = a % TAU;
  return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function dist2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

export function pick<T>(list: readonly T[], rng: () => number): T {
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))]!;
}

export function copyVec3(v: Readonly<Vec3>): Vec3 {
  return { x: v.x, y: v.y, z: v.z };
}
