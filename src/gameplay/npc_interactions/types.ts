import type { EntityId } from '../../contracts/entity.ts';
import type { Weather } from '../../contracts/environment.ts';
import type { Vec3 } from '../../contracts/math.ts';
import { ROLES } from '../../actors/npc_roles.ts';
import type { Role } from '../../actors/npc_roles.ts';
import type { CampusDeeds } from './dialogue_campus.ts';
import type { CampusDeedsV3 } from './dialogue_campus_v3.ts';
import type { CampusDeedsV4 } from './dialogue_campus_v4.ts';
import type { CampusDeedsV5 } from './dialogue_campus_v5.ts';

/** SaveV1.progress keys (every stored value is a non-negative finite integer). */
export const NPC_AFFINITY_SAVE_KEY = 'npc.affinity';
export const npcRoleAffinityKey = (role: Role): string => `npc.affinity.${role}`;
export const SHOP_STAMPS_SAVE_KEY = 'shop.stamps';
export const shopStampKey = (shopId: string): string => `shop.stamps.${shopId}`;
export const KARAOKE_BEST_SAVE_KEY = 'karaoke.best';
export const KARAOKE_PLAYS_SAVE_KEY = 'karaoke.plays';

/** Maximum affinity level per NPC role (0..5). */
export const MAX_NPC_AFFINITY = 5;
/** Interaction radius (m) for 1:1 NPC conversation. */
export const NPC_TALK_RADIUS_M = 2.6;
/** Maximum distance (m) before an open 1:1 conversation auto-closes. */
export const NPC_TALK_LEAVE_M = 5.5;
/** Price (KRW) for gifting coffee/snack to an NPC. */
export const NPC_GIFT_PRICE = 1500;
/** Number of visits required to become a regular customer (단골). */
export const REGULAR_THRESHOLD = 3;
/** Regular customer discount factor (20% off). */
export const REGULAR_DISCOUNT_RATE = 0.2;
/** Radius (m) around the grand piano where nearby NPCs react with nods & applause. */
export const PIANO_REACT_RADIUS_M = 12;

export type TimeBand = 'morning' | 'lunch' | 'afternoon' | 'late';
export type CampusZone = 'main_campus' | 'science' | 'chamsari' | 'beophu' | 'hospital';
export type StudentRank = 'senior' | 'junior' | 'peer';

export interface DialogueContext {
  readonly role: Role;
  readonly studentRank: StudentRank;
  readonly clockMinutes: number;
  readonly timeBand: TimeBand;
  readonly weather: Weather;
  readonly zone: CampusZone;
  readonly credits: number;
  readonly warningLevel: number;
  readonly affinity: number;
  readonly recentIncident: boolean;
  /** What the player has done on the campus, read once when the talk began. Without it people say only what they said before. */
  readonly deeds?: CampusDeeds;
  /** The same for the sights of the third set. Without it nobody mentions them. It counts only together with deeds. */
  readonly deedsV3?: CampusDeedsV3;
  /** The same for the fourth set: tigers, drift zones, lanterns, sports grounds. It counts only together with deeds. */
  readonly deedsV4?: CampusDeedsV4;
  /** The same for the fifth set: lost things, the taxi, and the new sights of the campus and its streets. It counts only together with deeds. */
  readonly deedsV5?: CampusDeedsV5;
  /** Campus lines told so far. The dialogue adds to it, so that nobody repeats a line too soon. */
  readonly heard?: Set<string>;
}

export interface NearbyLandmarkHint {
  readonly label: string;
  readonly kind: 'mission' | 'shop' | 'indoor';
  readonly direction: string;
  readonly distanceM: number;
}

export type TalkChoiceId = 1 | 2 | 3;

export interface TalkChoice {
  readonly id: TalkChoiceId;
  readonly label: string;
  readonly sublabel: string;
  readonly enabled: boolean;
}

export interface TalkSession {
  readonly npcId: EntityId;
  readonly role: Role;
  readonly speaker: string;
  readonly roleBadge: string;
  readonly affinity: number;
  readonly zone: CampusZone;
  readonly greeting: string;
  readonly reply: string | null;
  readonly replyTone: 'info' | 'good' | 'warn';
  readonly greeted: boolean;
  readonly gifted: boolean;
  readonly choices: readonly TalkChoice[];
}

export type BeatGrade = 'perfect' | 'good' | 'miss';

export interface KaraokeState {
  readonly active: boolean;
  readonly songTitle: string;
  readonly totalBeats: number;
  readonly beatIndex: number;
  /** 0..1 progress within the current beat window; target center is 0.5. */
  readonly beatPhase: number;
  readonly score: number;
  readonly hits: readonly (BeatGrade | null)[];
  readonly lastGrade: BeatGrade | null;
  readonly lastFlash: string | null;
}

export interface KnowledgeCard {
  readonly title: string;
  readonly subtitle: string;
  readonly body: string;
  readonly buffLine: string;
  readonly remainingS: number;
}

export interface FloatingBubble {
  readonly key: string;
  readonly entityId: EntityId;
  readonly speaker: string | null;
  readonly text: string;
  readonly tag: 'talk' | 'gift' | 'piano' | 'shop';
  readonly yOffset: number;
  remainingS: number;
}

export interface NpcInteractionsOptions {
  readonly headless?: boolean;
}

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export const dist2D = (ax: number, az: number, bx: number, bz: number): number => Math.hypot(ax - bx, az - bz);

export const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export const pickDet = <T>(list: readonly T[], rng: () => number): T =>
  list[Math.min(list.length - 1, Math.floor(rng() * list.length))]!;

export const formatWon = (n: number): string => `₩${Math.max(0, Math.round(n)).toLocaleString('ko-KR')}`;

/** Convert clockMinutes (0..1440) to Korea University campus time bands. */
export function timeBandOf(clockMinutes: number): TimeBand {
  const m = ((clockMinutes % 1440) + 1440) % 1440;
  if (m >= 360 && m < 660) return 'morning';
  if (m >= 660 && m < 840) return 'lunch';
  if (m >= 840 && m < 1140) return 'afternoon';
  return 'late';
}

/** Korean cardinal direction + rounded distance string. */
const DIRECTIONS = ['북쪽', '북동쪽', '동쪽', '남동쪽', '남쪽', '남서쪽', '서쪽', '북서쪽'] as const;
export function directionTo(from: Pick<Vec3, 'x' | 'z'>, to: Pick<Vec3, 'x' | 'z'>): { direction: string; distanceM: number } {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const idx = (Math.round(Math.atan2(dx, -dz) / (Math.PI / 4)) + 8) % 8;
  const distanceM = Math.max(5, Math.round(Math.hypot(dx, dz) / 5) * 5);
  return { direction: DIRECTIONS[idx]!, distanceM };
}

/**
 * Resolve one of the 5 KU / Anam zones from world coordinates (and optional quarter hint).
 * Matches real world.json coordinates:
 * - hospital_district: x <= -480, z < 260 (atrium -605,65; pharmacies -526,229; medice)
 * - science: x <= -480, z >= 260 (hana_square, science_library, science_plaza)
 * - chamsari: x in (-520, -260], z >= 180 (chamsari_karaoke -400,488; shop_cu/waffle/bunsik; anam station)
 * - beophu: z <= -320, x > -340 (beophu_cafe 94,-557; beophu_diner 2,-531)
 * - main_campus: central KU campus (본관, 중도, SK미래관, 정경관, 경영, 안암책빵 주변)
 */
export function resolveCampusZone(pos: Pick<Vec3, 'x' | 'z'>, placeId?: string | null): CampusZone {
  if (placeId) {
    if (placeId.startsWith('hospital_district') || placeId === 'medice-hospital') return 'hospital';
    if (placeId === 'beophu_cafe' || placeId === 'beophu_diner') return 'beophu';
    if (placeId === 'hana_square' || placeId === 'science_library' || placeId === 'science_plaza') return 'science';
    if (
      placeId === 'chamsari_karaoke' ||
      placeId === 'shop_cu' ||
      placeId === 'shop_waffle' ||
      placeId === 'shop_bunsik' ||
      placeId === 'anam_station'
    ) {
      return 'chamsari';
    }
  }
  const { x, z } = pos;
  if (x <= -485 && z < 265) return 'hospital';
  if (x <= -475 && z >= 265) return 'science';
  if (z <= -300 && x >= -340) return 'beophu';
  if (x <= -280 && z >= 175) return 'chamsari';
  return 'main_campus';
}

/**
 * Lossless base-6 packing of all 9 role affinities (0..5 each) into a single non-negative safe integer
 * stored at SaveV1.progress['npc.affinity'] (max value 6^9 - 1 = 10,077,695).
 */
export function packRoleAffinities(map: Readonly<Record<Role, number>>): number {
  let acc = 0;
  let mult = 1;
  for (const role of ROLES) {
    const v = clamp(Math.floor(map[role] ?? 0), 0, MAX_NPC_AFFINITY);
    acc += v * mult;
    mult *= MAX_NPC_AFFINITY + 1;
  }
  return acc;
}

export function unpackRoleAffinities(packed: number): Record<Role, number> {
  const out = {} as Record<Role, number>;
  let rem = Number.isFinite(packed) && packed > 0 ? Math.floor(packed) : 0;
  const base = MAX_NPC_AFFINITY + 1;
  for (const role of ROLES) {
    out[role] = rem % base;
    rem = Math.floor(rem / base);
  }
  return out;
}

export function emptyRoleAffinities(): Record<Role, number> {
  const out = {} as Record<Role, number>;
  for (const role of ROLES) out[role] = 0;
  return out;
}
