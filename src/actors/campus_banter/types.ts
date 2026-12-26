import type { EntityId } from '../../contracts/entity.ts';
import type { CampusDeeds, DeedId } from '../../gameplay/npc_interactions/dialogue_campus.ts';

export type BanterZone =
  | 'main_gate' | 'central_plaza' | 'main_hall' | 'minju' | 'campus'
  | 'chamsari' | 'ogeori' | 'godaeap' | 'beophu'
  | 'hospital' | 'science' | 'anam';

/** Sights that people talk about when they walk past. */
export type Landmark =
  | 'club_fair' | 'food_truck' | 'night_stall' | 'cafe_patio' | 'subway' | 'bike' | 'clock' | 'speed_trap' | 'bus_shelter';
/** Id of the closest sight of every kind within reach of the person who speaks, or null. */
export type NearSites = Record<Landmark, string | null>;

/** Places of campus life that the third set of lines talks about. */
export type CampusSpot = 'history_walk' | 'campus_busking' | 'cat_shelters' | 'delivery_hubs' | 'food_trucks';
/** Id of the closest place of every kind within reach of the person who speaks, or null. */
export type NearSpots = Record<CampusSpot, string | null>;
/** The buskers play, rest because of the rain, or are not there at this hour. */
export type Stage = 'playing' | 'resting' | 'closed';
/** Places that the fourth set of lines talks about. */
export type CampusSpotV4 = 'night_lanterns' | 'sports_courts' | 'drift_zones' | 'v4_street_props';
/** Id of the closest of them of every kind within reach of the person who speaks, or null. */
export type NearSpotsV4 = Record<CampusSpotV4, string | null>;
/** Places that the fifth set of lines talks about. */
export type CampusSpotV5 =
  | 'photo_frames' | 'street_murals' | 'autumn_carpet' | 'ceremonial_flags' | 'college_monoliths' | 'taxi_stands' | 'roof_signs' | 'smart_crosswalks' | 'plaza_props';
/** Id of the closest of them of every kind within reach of the person who speaks, or null. */
export type NearSpotsV5 = Record<CampusSpotV5, string | null>;
/**
 * What the player has finished: panels, stages, shelters, three deliveries, three in a row, club booths, nine stars of the running club.
 * For the fourth set: some golden tigers or all of them, some stars of the drift zones or all of them, the whole quiz, the highest title of the codex.
 * For the fifth set: some lost things or all of them, some rides of the taxi, three in a row, the title for ten, half of the codex or all of it.
 */
export type FameId =
  | 'history_all' | 'busking_all' | 'cats_all' | 'courier' | 'courier_streak' | 'fair_all' | 'running_ace'
  | 'tiger_found' | 'tiger_all' | 'drift_first' | 'drift_king' | 'quiz_full' | 'codex_top'
  | 'lost_first' | 'lost_all' | 'taxi_first' | 'taxi_streak' | 'taxi_master' | 'codex_half' | 'codex_full';
export type CampusFames = ReadonlySet<FameId>;

/** What a line depends on, read once when somebody is about to speak. */
export interface BanterMoment {
  readonly zone: BanterZone;
  /** 0..1440 */ readonly clockMinutes: number;
  /** 0..1 */ readonly night: number;
  /** 0..1 */ readonly rain: number;
  readonly student: boolean;
  readonly umbrella: boolean;
  /** 버찌 is at home on 중앙광장 and does not follow the player. */ readonly catAtHome: boolean;
  /** The sky is clear. Left out: it is not. */ readonly clear?: boolean;
  /** Left out: no sight is near. */ readonly near?: Readonly<NearSites>;
  /** What the player is known for. Left out: nothing. */ readonly deeds?: CampusDeeds;
  /** Left out: no place of campus life is near. */ readonly spots?: Readonly<NearSpots>;
  /** Left out: closed. */ readonly stage?: Stage;
  /** Left out: no place of the fourth set is near. */ readonly spotsV4?: Readonly<NearSpotsV4>;
  /** Left out: no place of the fifth set is near. */ readonly spotsV5?: Readonly<NearSpotsV5>;
  /** Left out: nothing. */ readonly fames?: CampusFames;
}

export interface BanterLine {
  readonly id: string;
  readonly text: string;
  /** Zones where it is said. Left out: anywhere around Anam. */ readonly at?: readonly BanterZone[];
  /** Clear is dry and without clouds. */ readonly sky?: 'rain' | 'dry' | 'clear';
  readonly light?: 'day' | 'night';
  /** Minutes since midnight, from included and to excluded. May run past midnight. */ readonly hours?: readonly [from: number, to: number];
  readonly who?: 'student';
  readonly needs?: 'no_umbrella' | 'cat_at_home';
  /** Only beside a sight of this kind, or beside those of its sites that are listed. */ readonly near?: { readonly mark: Landmark; readonly sites?: readonly string[] };
  /** Only in the last minutes before the full hour, or in the first ones after it. */ readonly chime?: 'before' | 'after';
  /** Only about a player who has done this. */ readonly deed?: DeedId;
  /** Only beside a place of this kind, or beside those of its sites that are listed. */ readonly spot?: { readonly mark: CampusSpot; readonly sites?: readonly string[] };
  /** Only while the buskers play, or while they rest in the rain. */ readonly stage?: Exclude<Stage, 'closed'>;
  /** Only beside a place of the fourth set of this kind, or beside those of its sites that are listed. */ readonly spotV4?: { readonly mark: CampusSpotV4; readonly sites?: readonly string[] };
  /** Only beside a place of the fifth set of this kind, or beside those of its sites that are listed. */ readonly spotV5?: { readonly mark: CampusSpotV5; readonly sites?: readonly string[] };
  /** Only about a player who has finished this. */ readonly fame?: FameId;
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
  /** 2: the lines of LINES. 3: those of LINES_V3 as well. 4: those of LINES_V4 on top. 5: those of LINES_V5 too, as in the game itself, which starts with createModule(). Left out: 2. */ readonly edition?: 2 | 3 | 4 | 5;
}
