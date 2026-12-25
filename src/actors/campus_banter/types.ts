import type { EntityId } from '../../contracts/entity.ts';

export type BanterZone =
  | 'main_gate' | 'central_plaza' | 'main_hall' | 'minju' | 'campus'
  | 'chamsari' | 'ogeori' | 'godaeap' | 'beophu'
  | 'hospital' | 'science' | 'anam';

/** What a line depends on, read once when somebody is about to speak. */
export interface BanterMoment {
  readonly zone: BanterZone;
  /** 0..1440 */ readonly clockMinutes: number;
  /** 0..1 */ readonly night: number;
  /** 0..1 */ readonly rain: number;
  readonly student: boolean;
  readonly umbrella: boolean;
  /** 버찌 is at home on 중앙광장 and does not follow the player. */ readonly catAtHome: boolean;
}

export interface BanterLine {
  readonly id: string;
  readonly text: string;
  /** Zones where it is said. Left out: anywhere around Anam. */ readonly at?: readonly BanterZone[];
  readonly sky?: 'rain' | 'dry';
  readonly light?: 'day' | 'night';
  /** Minutes since midnight, from included and to excluded. May run past midnight. */ readonly hours?: readonly [from: number, to: number];
  readonly who?: 'student';
  readonly needs?: 'no_umbrella' | 'cat_at_home';
}

/** Pixels on the screen. */
export interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

/** Why nothing may be said now. */
export type YieldReason = 'screen' | 'subtitle' | 'mission' | 'pursuit' | 'reaction' | 'overlay';

export interface BanterBubble {
  readonly entityId: EntityId;
  readonly lineId: string;
  readonly text: string;
  readonly zone: BanterZone;
  /** seconds since it appeared */ readonly ageS: number;
  /** 0..1 */ readonly opacity: number;
  readonly box: Box;
}

export interface BanterStats {
  readonly shown: number;
  readonly active: number;
  readonly nextInS: number;
  readonly coolingDown: number;
  readonly yielding: YieldReason | null;
  readonly lastFrameMs: number;
}

export interface CampusBanterOptions {
  /** Keeps the logic and leaves the page alone. */ readonly headless?: boolean;
  readonly seed?: number;
  /** Seconds between two new bubbles. */ readonly gapS?: readonly [min: number, max: number];
}
