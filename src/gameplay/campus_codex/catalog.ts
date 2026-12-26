import { BEOJJI_FOLLOW_AFFINITY, BEOJJI_SAVE_KEY } from '../../actors/street_life/types.ts';
import { countTasted, STALL_COUNT, TASTED_KEY, tastedMask } from '../../places/anam_food_stalls/sites.ts';
import { pointOf as signPoint, ROOF_SIGNS } from '../../places/anam_rooftop_signs/sites.ts';
import { CROSSWALK_SITES } from '../../places/anam_smart_crosswalks/sites.ts';
import { BOARD_COUNT, countRead, READ_KEY, readMask } from '../../places/campus_boards/sites.ts';
import { countTipped, SITE_COUNT as STAGE_COUNT, TIPPED_KEY, tippedMask } from '../../places/campus_busking/sites.ts';
import { countFed, FED_KEY, fedMask, SHELTER_COUNT } from '../../places/campus_cat_shelters/sites.ts';
import { CLOCK_SITES } from '../../places/campus_clocks/sites.ts';
import { BOOTH_COUNT, countVisited, VISITED_KEY, visitedMask } from '../../places/campus_club_fair/sites.ts';
import { CHEER_KEY } from '../../places/campus_festival/cheer.ts';
import {
  countRead as countPanels,
  READ_KEY as HISTORY_KEY,
  readMask as panelMask,
  SITE_COUNT as PANEL_COUNT,
} from '../../places/campus_history_walk/sites.ts';
import { PHOTO_FRAME_SITES } from '../../places/campus_photo_frames/sites.ts';
import { countSeen, SEEN_KEY, seenMask, VIEW_COUNT } from '../../places/campus_viewpoints/sites.ts';
import { SITES as WATER_SITES } from '../../places/water_craft/sites.ts';
import { countOf as deliveriesOf, DONE_KEY as DELIVERIES_KEY } from '../anam_delivery_express/catalog.ts';
import {
  DRIFT_ZONES,
  recordKey as driftKey,
  recordOf as driftRecordOf,
  starsOf as driftStarsOf,
  TOTAL_STARS as DRIFT_STARS,
} from '../anam_drift_zones/catalog.ts';
import { MAX_KMH, recordKey, SPEED_TRAPS, starsFor, TOTAL_STARS } from '../anam_speed_traps/catalog.ts';
import { BEST_STREAK_KEY as TAXI_STREAK_KEY, countOf as taxiCount, DONE_KEY as TAXI_KEY, TITLE_RIDES } from '../anam_taxi_dispatch/catalog.ts';
import { countOf as countTigers, FOUND_KEY, maskOf as tigerMask, TIGER_TOTAL } from '../campus_hidden_tigers/catalog.ts';
import { BARISTA_KEY, PRESS_KEY, STUDY_KEY } from '../campus_jobs/catalog.ts';
import { countOf as countReturned, FOUND_KEY as LOST_FOUND_KEY, ITEM_TOTAL, maskOf as lostFoundMask } from '../campus_lost_and_found/catalog.ts';
import { countSolved, QUESTION_COUNT, readMask as solvedMask, SOLVED_KEY } from '../campus_quiz/catalog.ts';
import { COURSES, recordKey as runKey, recordOf, starsOf } from '../campus_running_club/catalog.ts';
import { RIDES_KEY, ridesOf } from '../campus_shuttle_travel/catalog.ts';
import {
  npcRoleAffinityKey,
  REGULAR_THRESHOLD,
  SHOP_STAMPS_SAVE_KEY,
} from '../npc_interactions/types.ts';
import { ANAM_12_LANDMARKS, PHOTO_COUNT_KEY, photoStampKey } from '../photo_challenge/catalog.ts';
import { ATM_WITHDRAWALS_KEY, PRINTED_REPORT_KEY, VENDING_DRINKS_KEY } from '../world_interactions/kiosks.ts';
import { MONUMENTS_FOUND_KEY } from '../world_interactions/monuments.ts';

/**
 * Catalog of '고대 생활 도감': 76 milestones in 5 categories and the 11 student titles.
 * Zone centres follow CAMPUS_DISTRICTS (src/ui/radar.ts), the campus_animals habitats, the campus_ambience anchors and the sites of the
 * fountain, the 4.18 tower and the science campus. tests/gameplay/campus_codex.test.ts measures them against public/data/world.json.
 * Ids are part of the saved game: entries may be added, but an id never changes or goes away.
 */

export type CodexCategoryId = 'explore' | 'animal' | 'life' | 'photo' | 'night';

export interface CodexCategory {
  readonly id: CodexCategoryId;
  readonly label: string;
}

export const CODEX_CATEGORIES: readonly CodexCategory[] = [
  { id: 'explore', label: '캠퍼스 탐방' },
  { id: 'animal', label: '동물 친구' },
  { id: 'life', label: '미식·생활' },
  { id: 'photo', label: '포토·활동' },
  { id: 'night', label: '밤과 계절' },
];

export interface CodexZone {
  readonly x: number;
  readonly z: number;
  /** Metres. */
  readonly r: number;
}

/** Facts that no other module keeps in SaveV1.progress; the tracker supplies them. */
export type CodexSignal = 'dogsPetted' | 'benchRests' | 'missionsCleared' | 'moneyEarned' | 'bellsHeard';

/** One place to read a number from. The highest of all sources counts. */
export type CodexSource =
  | { readonly from: 'key'; readonly key: string }
  /** Highest value below a key prefix. 'worth' multiplies it, for keys that are plain 0/1 marks. */
  | { readonly from: 'prefix'; readonly prefix: string; readonly worth?: number }
  /** How many of these keys are set. */
  | { readonly from: 'flags'; readonly keys: readonly string[] }
  /** A number worked out from the saved progress, for keys that hold a set of bits or a record. */
  | { readonly from: 'saved'; readonly count: (progress: Readonly<Record<string, number>>) => number }
  | { readonly from: 'signal'; readonly signal: CodexSignal };

export type CodexRule =
  | {
      readonly kind: 'zone';
      readonly zones: readonly CodexZone[];
      readonly onFoot?: boolean;
      /** Least darkness, 0 to 1. */
      readonly night?: number;
      /** Rain is falling and the player stands in the open. */
      readonly rain?: boolean;
    }
  | { readonly kind: 'count'; readonly target: number; readonly sources: readonly CodexSource[] };

export interface CodexMilestone {
  /** Stored as SaveV1.progress['codex.<id>'] = 1. */
  readonly id: string;
  readonly category: CodexCategoryId;
  readonly title: string;
  /** How to get it, shown in the drawer. */
  readonly hint: string;
  readonly rewardWon: number;
  readonly rule: CodexRule;
}

export const CODEX_COUNT = 76;
export const CODEX_PREFIX = 'codex.';
export const codexKey = (id: string): string => CODEX_PREFIX + id;

/** Bookkeeping next to the milestone marks. No milestone may use these ids. */
export const CODEX_RANK_KEY = codexKey('rank');
export const CODEX_EARNED_KEY = codexKey('earned');
export const CODEX_MISSIONS_KEY = codexKey('missions');

export const NIGHT_LEVEL = 0.5;
export const DEEP_NIGHT_LEVEL = 0.7;
export const RAIN_LEVEL = 0.2;
/** The main hall bell counts as heard within this distance, metres. */
export const BELL_RADIUS_M = 120;
export const ALLOWANCE_TARGET_WON = 30_000;
/** A waterfall or pond counts as visited within this distance from the middle of its outline, metres. */
export const WATER_RADIUS_M = 22;
/** A post clock of campus_clocks counts as visited within this distance, metres. */
export const CLOCK_RADIUS_M = 18;
/** A photo arch of campus_photo_frames counts as visited within this distance, metres. */
export const PHOTO_FRAME_RADIUS_M = 12;
/** Around the middle of a crossing of anam_smart_crosswalks, so that both of its strips lie inside, metres. */
export const CROSSWALK_RADIUS_M = 14;
/** Around the point in the street below a sign of anam_rooftop_signs, which lies this far in front of the wall, metres. */
export const ROOFTOP_RADIUS_M = 30;
export const ROOFTOP_STREET_M = 8;

const zone = (x: number, z: number, r: number): CodexZone => ({ x, z, r });

/** Around a site of water_craft, by its area id in world.json. */
function waterZone(id: string): CodexZone {
  const site = WATER_SITES.find((q) => q.id === id);
  if (!site) throw new Error('campus_codex: water_craft has no site ' + id);
  return zone(site.x, site.z, WATER_RADIUS_M);
}

const chamsariCentre = zone(-410, 425, 120);
const chamsari = [chamsariCentre];
/** The plaza itself and the 4.18 memorial tower at its entrance. */
const democracyPlaza = [zone(-160, 148, 45), zone(-120, 110, 25)];

export const ZONES = {
  mainGate: [zone(4.5, -1, 32)],
  centralPlaza: [zone(-29.5, -36, 42)],
  mainHall: [zone(-145, -130, 38)],
  democracyPlaza,
  squirrelPath: [zone(-214, -124, 30)],
  chamsari,
  /** 법후, 참살이길, 안암병원. */
  anamQuarters: [zone(35, -535, 110), zone(-410, 425, 120), zone(-620, 115, 130)],
  /** Where the two squirrels of 다람쥐길 live. */
  squirrelHomes: [zone(-216, -130, 9), zone(-210, -127, 9)],
  /** Landing spots of the central plaza, clock tower and main hall flocks. */
  pigeonFlocks: [zone(-42, 5, 9), zone(-18, 5, 9), zone(0, -40, 10), zone(-142, -124, 9), zone(-117, -111, 10)],
  campus: [zone(-135, -75, 295)],
  /** 애기능 동산, 하나스퀘어, 창의관 앞. */
  scienceCampus: [zone(-638, 466, 40), zone(-710, 366, 30), zone(-701, 555.5, 30)],
  /** The fountain of campus_living_fx. */
  plazaFountain: [zone(-29.5, -28.5, 15)],
  /** 종암로5길 behind the law school, west of the 법후 circle of anamQuarters. */
  beophuAlley: [zone(-70, -398, 26)],
  /** The tower of campus_monuments. */
  monument418: [zone(-120, 110, 18)],
  /** 경영대학 인공폭포, 검은벽 인공폭포. */
  waterfalls: [waterZone('786081236'), waterZone('786081237')],
  /** 고려대학교 육생비오톱, the one with water in it. */
  ecoPond: [waterZone('802936071')],
  nightWalk: [...chamsari, ...democracyPlaza],
  /** Every post clock of campus_clocks. */
  campusClocks: CLOCK_SITES.map((c) => zone(c.x, c.z, CLOCK_RADIUS_M)),
  /** Every arch of campus_photo_frames. */
  photoFrames: PHOTO_FRAME_SITES.map((q) => zone(q.x, q.z, PHOTO_FRAME_RADIUS_M)),
  /** Every crossing of anam_smart_crosswalks. */
  smartCrosswalks: CROSSWALK_SITES.map((q) => zone(...q.at, CROSSWALK_RADIUS_M)),
  /** The street below the signs of anam_rooftop_signs, without those that reach the middle of 참살이길: that spot belongs to night_chamsari. */
  rooftopSigns: ROOF_SIGNS.map((q) => zone(...signPoint(q, 0, ROOFTOP_STREET_M), ROOFTOP_RADIUS_M))
    .filter((q) => Math.hypot(q.x - chamsariCentre.x, q.z - chamsariCentre.z) > q.r),
} as const satisfies Record<string, readonly CodexZone[]>;

const photos: readonly CodexSource[] = [
  { from: 'key', key: PHOTO_COUNT_KEY },
  { from: 'flags', keys: ANAM_12_LANDMARKS.map((l) => photoStampKey(l.id)) },
];

// The masks and records are read as their own modules read them, so a damaged value counts here as it does there.
const boardsRead: readonly CodexSource[] = [{ from: 'saved', count: (p) => countRead(readMask(p[READ_KEY])) }];
const stallsTasted: readonly CodexSource[] = [{ from: 'saved', count: (p) => countTasted(tastedMask(p[TASTED_KEY])) }];
const shuttleRides: readonly CodexSource[] = [{ from: 'saved', count: (p) => ridesOf(p[RIDES_KEY]) }];
const viewsSeen: readonly CodexSource[] = [{ from: 'saved', count: (p) => countSeen(seenMask(p[SEEN_KEY])) }];
const quizSolved: readonly CodexSource[] = [{ from: 'saved', count: (p) => countSolved(solvedMask(p[SOLVED_KEY])) }];
/** Stars of all speed cameras together. A record is kept in tenths of a km/h. */
const speedStars: readonly CodexSource[] = [{
  from: 'saved',
  count: (p) => SPEED_TRAPS.reduce((sum, trap) => {
    const record = p[recordKey(trap.id)];
    return typeof record === 'number' && Number.isFinite(record) && record > 0 ? sum + starsFor(trap, Math.min(MAX_KMH * 10, Math.round(record))) : sum;
  }, 0),
}];
const boothsVisited: readonly CodexSource[] = [{ from: 'saved', count: (p) => countVisited(visitedMask(p[VISITED_KEY])) }];
const panelsRead: readonly CodexSource[] = [{ from: 'saved', count: (p) => countPanels(panelMask(p[HISTORY_KEY])) }];
const stagesTipped: readonly CodexSource[] = [{ from: 'saved', count: (p) => countTipped(tippedMask(p[TIPPED_KEY])) }];
/** Stars of all running courses together, three on each. A record is kept in tenths of a second. */
const runStars: readonly CodexSource[] = [{ from: 'saved', count: (p) => COURSES.reduce((sum, c) => sum + starsOf(c, recordOf(p[runKey(c.id)])), 0) }];
const RUN_STARS = COURSES.length * 3;
const sheltersFed: readonly CodexSource[] = [{ from: 'saved', count: (p) => countFed(fedMask(p[FED_KEY])) }];
const deliveriesDone: readonly CodexSource[] = [{ from: 'saved', count: (p) => deliveriesOf(p[DELIVERIES_KEY]) }];
const tigersFound: readonly CodexSource[] = [{ from: 'saved', count: (p) => countTigers(tigerMask(p[FOUND_KEY])) }];
/** Stars of all drift zones together. A record is a whole number of points. */
const driftStars: readonly CodexSource[] = [{ from: 'saved', count: (p) => DRIFT_ZONES.reduce((sum, q) => sum + driftStarsOf(q, driftRecordOf(p[driftKey(q.id)])), 0) }];
const itemsReturned: readonly CodexSource[] = [{ from: 'saved', count: (p) => countReturned(lostFoundMask(p[LOST_FOUND_KEY])) }];
const taxiRides: readonly CodexSource[] = [{ from: 'saved', count: (p) => taxiCount(p[TAXI_KEY]) }];
const taxiStreak: readonly CodexSource[] = [{ from: 'saved', count: (p) => taxiCount(p[TAXI_STREAK_KEY]) }];

export const CODEX_MILESTONES: readonly CodexMilestone[] = [
  // ---- 캠퍼스 탐방 (19)
  { id: 'visit_main_gate', category: 'explore', title: '정문 첫 발도장', hint: '고려대 정문 앞에 서 보세요.', rewardWon: 500, rule: { kind: 'zone', zones: ZONES.mainGate } },
  { id: 'visit_central_plaza', category: 'explore', title: '중앙광장 한복판', hint: '정문을 지나 중앙광장 잔디까지 걸어 보세요.', rewardWon: 500, rule: { kind: 'zone', zones: ZONES.centralPlaza } },
  { id: 'visit_main_hall', category: 'explore', title: '본관 돌계단 아래', hint: '중앙광장 끝, 석조 본관 앞에 가 보세요.', rewardWon: 500, rule: { kind: 'zone', zones: ZONES.mainHall } },
  { id: 'visit_democracy_plaza', category: 'explore', title: '민주광장 입성', hint: '4.18 기념탑을 지나 민주광장에 들러 보세요.', rewardWon: 500, rule: { kind: 'zone', zones: ZONES.democracyPlaza } },
  { id: 'visit_squirrel_path', category: 'explore', title: '다람쥐길 산책', hint: '본관 뒤에서 인촌기념관으로 오르는 다람쥐길을 찾아가세요.', rewardWon: 500, rule: { kind: 'zone', zones: ZONES.squirrelPath } },
  { id: 'visit_anam_quarter', category: 'explore', title: '안암 생활권 진출', hint: '법후, 참살이길, 안암병원 가운데 한 곳에 가 보세요.', rewardWon: 1000, rule: { kind: 'zone', zones: ZONES.anamQuarters } },
  { id: 'science_campus', category: 'explore', title: '자연계 캠퍼스 순례', hint: '애기능 동산, 하나스퀘어, 창의관 앞 가운데 한 곳에 가 보세요.', rewardWon: 1000, rule: { kind: 'zone', zones: ZONES.scienceCampus } },
  { id: 'plaza_fountain', category: 'explore', title: '중앙광장 분수 산책', hint: '중앙광장 한가운데 분수 곁까지 다가가 보세요.', rewardWon: 500, rule: { kind: 'zone', zones: ZONES.plazaFountain } },
  { id: 'beophu_alley', category: 'explore', title: '법후 골목 산책가', hint: '법학관 뒤 북악산로를 건너 종암로5길 골목을 걸어 보세요.', rewardWon: 700, rule: { kind: 'zone', zones: ZONES.beophuAlley } },
  { id: 'monument_418', category: 'explore', title: '4.18 기념탑 참배', hint: '민주광장 어귀의 4.18 기념탑 앞에 서 보세요.', rewardWon: 700, rule: { kind: 'zone', zones: ZONES.monument418 } },
  { id: 'campus_waterfall', category: 'explore', title: '캠퍼스 인공폭포 발견', hint: '경영대학 옆이나 자연계 캠퍼스 검은벽의 인공폭포 가까이 가 보세요.', rewardWon: 1000, rule: { kind: 'zone', zones: ZONES.waterfalls } },
  { id: 'eco_pond', category: 'explore', title: '육생비오톱 산책', hint: 'SK미래관 곁 육생비오톱 연못가를 걸어 보세요.', rewardWon: 1000, rule: { kind: 'zone', zones: ZONES.ecoPond } },
  { id: 'viewpoint_first', category: 'explore', title: '캠퍼스 첫 조망', hint: '캠퍼스 전망 포인트에서 E로 풍경을 감상해 보세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: viewsSeen } },
  { id: 'viewpoint_all', category: 'explore', title: '안암 5대 전망 완주', hint: '캠퍼스 전망 포인트 ' + VIEW_COUNT + '곳의 풍경을 모두 감상하세요.', rewardWon: 3000, rule: { kind: 'count', target: VIEW_COUNT, sources: viewsSeen } },
  { id: 'history_first', category: 'explore', title: '고대 120년 첫 발걸음', hint: '캠퍼스에 선 고려대 역사 패널 앞에서 E로 이야기를 읽어 보세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: panelsRead } },
  { id: 'history_all', category: 'explore', title: '고려대 120년 역사 완주', hint: '정문 안쪽부터 하나스퀘어까지 역사 패널 ' + PANEL_COUNT + '곳을 모두 읽으세요.', rewardWon: 3000, rule: { kind: 'count', target: PANEL_COUNT, sources: panelsRead } },
  { id: 'hidden_tiger_first', category: 'explore', title: '황금 호랑이 첫 발견', hint: '캠퍼스와 안암 골목에 숨은 황금 호랑이 상을 찾아 E로 수집해 보세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: tigersFound } },
  { id: 'hidden_tiger_all', category: 'explore', title: '황금 호랑이 10종 정복', hint: '숨은 황금 호랑이 상 ' + TIGER_TOTAL + '종을 모두 찾으세요.', rewardWon: 4000, rule: { kind: 'count', target: TIGER_TOTAL, sources: tigersFound } },
  { id: 'photo_frame_visit', category: 'explore', title: '1905 크림슨 포토 아치', hint: '중앙광장, 본관, 민주광장, 하나스퀘어의 크림슨 포토 아치 가운데 한 곳에 가 보세요.', rewardWon: 1000, rule: { kind: 'zone', zones: ZONES.photoFrames } },

  // ---- 고대 동물 친구 (6)
  { id: 'friend_beojji', category: 'animal', title: '버찌의 간택', hint: '중앙광장 고양이 버찌와 친해져 친밀도 ' + BEOJJI_FOLLOW_AFFINITY + '을 채우세요.', rewardWon: 1500, rule: { kind: 'count', target: BEOJJI_FOLLOW_AFFINITY, sources: [{ from: 'key', key: BEOJJI_SAVE_KEY }] } },
  { id: 'pet_dog', category: 'animal', title: '동네 강아지 쓰다듬기', hint: '법후, 참살이길, 제기동의 강아지를 E로 쓰다듬으세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: [{ from: 'signal', signal: 'dogsPetted' }] } },
  { id: 'meet_squirrel', category: 'animal', title: '다람쥐와 눈 맞추기', hint: '걸어서 다람쥐길 다람쥐들의 보금자리 가까이 가 보세요.', rewardWon: 500, rule: { kind: 'zone', zones: ZONES.squirrelHomes, onFoot: true } },
  { id: 'meet_pigeons', category: 'animal', title: '비둘기 광장 탐방', hint: '중앙광장이나 본관 잔디의 비둘기 떼 곁을 걸어 보세요.', rewardWon: 500, rule: { kind: 'zone', zones: ZONES.pigeonFlocks, onFoot: true } },
  { id: 'cat_shelter_first', category: 'animal', title: '길냥이 첫 사료 나눔', hint: '캠퍼스 고양이 급식소에서 E로 사료와 물을 채워 주세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: sheltersFed } },
  { id: 'cat_shelter_all', category: 'animal', title: '안암 길냥이 수호천사', hint: '캠퍼스 고양이 급식소 ' + SHELTER_COUNT + '곳을 모두 돌봐 주세요.', rewardWon: 3000, rule: { kind: 'count', target: SHELTER_COUNT, sources: sheltersFed } },

  // ---- 안암 미식 & 생활 (18)
  { id: 'vending_drink', category: 'life', title: '자판기 한 캔', hint: '캠퍼스 자판기에서 음료를 뽑으세요.', rewardWon: 500, rule: { kind: 'count', target: 1, sources: [{ from: 'key', key: VENDING_DRINKS_KEY }] } },
  { id: 'print_report', category: 'life', title: '마감 3분 전 출력', hint: '무인출력기에서 과제 리포트를 출력하세요.', rewardWon: 700, rule: { kind: 'count', target: 1, sources: [{ from: 'key', key: PRINTED_REPORT_KEY }] } },
  { id: 'atm_cash', category: 'life', title: 'ATM 비상금', hint: '교내 ATM에서 오늘의 비상금을 인출하세요.', rewardWon: 500, rule: { kind: 'count', target: 1, sources: [{ from: 'key', key: ATM_WITHDRAWALS_KEY }] } },
  { id: 'bench_rest', category: 'life', title: '벤치에서 한숨', hint: '벤치나 광장 계단에 앉아 쉬어 가세요.', rewardWon: 500, rule: { kind: 'count', target: 1, sources: [{ from: 'signal', signal: 'benchRests' }] } },
  {
    id: 'shop_regular', category: 'life', title: '참살이 단골', hint: '안암 가게 한 곳에 ' + REGULAR_THRESHOLD + '번 들르거나 가게 주인과 친해지세요.', rewardWon: 2000,
    rule: {
      kind: 'count', target: REGULAR_THRESHOLD,
      sources: [
        { from: 'prefix', prefix: SHOP_STAMPS_SAVE_KEY + '.' },
        { from: 'prefix', prefix: 'regular.', worth: REGULAR_THRESHOLD },
        { from: 'key', key: npcRoleAffinityKey('shopkeeper') },
      ],
    },
  },
  { id: 'monument_seen', category: 'life', title: '기념비 앞에서', hint: '캠퍼스 기념비나 동상을 E로 살펴보세요.', rewardWon: 700, rule: { kind: 'count', target: 1, sources: [{ from: 'key', key: MONUMENTS_FOUND_KEY }, { from: 'prefix', prefix: 'monument.' }] } },
  { id: 'barista_first', category: 'life', title: '안암 카페 알바생', hint: '참살이길이나 안암역 카페 테라스에서 알바를 한 번 마치세요.', rewardWon: 700, rule: { kind: 'count', target: 1, sources: [{ from: 'key', key: BARISTA_KEY }] } },
  { id: 'barista_pro', category: 'life', title: '참살이 바리스타 달인', hint: '카페 알바를 세 번 마치세요.', rewardWon: 1500, rule: { kind: 'count', target: 3, sources: [{ from: 'key', key: BARISTA_KEY }] } },
  { id: 'study_focus', category: 'life', title: '시험기간 초집중', hint: '중앙도서관이나 LG-POSCO경영관 앞 라운지에서 집중 공부를 마치세요.', rewardWon: 700, rule: { kind: 'count', target: 1, sources: [{ from: 'key', key: STUDY_KEY }] } },
  { id: 'board_first', category: 'life', title: '고대 대자보 첫 열람', hint: '캠퍼스 게시판 앞에서 E로 대자보를 읽어 보세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: boardsRead } },
  { id: 'board_all', category: 'life', title: '안암 소식통', hint: '고대 게시판 ' + BOARD_COUNT + '곳의 대자보를 모두 읽으세요.', rewardWon: 2000, rule: { kind: 'count', target: BOARD_COUNT, sources: boardsRead } },
  { id: 'shuttle_first', category: 'life', title: '고대 순환 셔틀 첫 탑승', hint: '셔틀 정류장에서 E로 고대 순환 셔틀을 타 보세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: shuttleRides } },
  { id: 'shuttle_commuter', category: 'life', title: '셔틀 단골 통학러', hint: '고대 순환 셔틀을 다섯 번 타세요.', rewardWon: 2000, rule: { kind: 'count', target: 5, sources: shuttleRides } },
  { id: 'delivery_first', category: 'life', title: '안암 퀵배달 첫 완료', hint: '참살이길, 안암역, 법후의 픽업존에서 E로 주문을 받아 제시간에 배달해 보세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: deliveriesDone } },
  { id: 'delivery_pro', category: 'life', title: '참살이 번개 라이더', hint: '안암 퀵배달을 다섯 번 완료하세요.', rewardWon: 3000, rule: { kind: 'count', target: 5, sources: deliveriesDone } },
  { id: 'lost_found_first', category: 'life', title: '캠퍼스 분실물 첫 전달', hint: '캠퍼스와 안암 거리에 떨어진 분실물을 E로 주워 주인에게 돌려주세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: itemsReturned } },
  { id: 'lost_found_all', category: 'life', title: '안암 분실물 수호천사', hint: '분실물 ' + ITEM_TOTAL + '개를 모두 찾아 주인에게 돌려주세요.', rewardWon: 4000, rule: { kind: 'count', target: ITEM_TOTAL, sources: itemsReturned } },
  { id: 'taxi_first', category: 'life', title: '안암 콜택시 첫 운행', hint: '정문, 안암역, 고려대역, 안암병원의 택시 승차장에서 손님을 태워 목적지까지 모셔다드리세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: taxiRides } },

  // ---- 포토 & 활동 (21)
  { id: 'photo_first', category: 'photo', title: '안암 12경 첫 스탬프', hint: '안암 12경 가운데 한 곳을 촬영하세요.', rewardWon: 500, rule: { kind: 'count', target: 1, sources: photos } },
  { id: 'photo_six', category: 'photo', title: '안암 6경 수집', hint: '안암 12경 가운데 여섯 곳을 촬영하세요.', rewardWon: 1500, rule: { kind: 'count', target: 6, sources: photos } },
  { id: 'photo_all', category: 'photo', title: '안암 12경 완주', hint: '안암 12경을 모두 촬영하세요.', rewardWon: 2000, rule: { kind: 'count', target: 12, sources: photos } },
  { id: 'mission_clear', category: 'photo', title: '첫 미션 클리어', hint: '미션이나 활동을 하나 완료하세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: [{ from: 'signal', signal: 'missionsCleared' }] } },
  { id: 'allowance_saved', category: 'photo', title: '용돈 3만 원', hint: '용돈을 모두 합쳐 3만 원 벌어 보세요.', rewardWon: 1500, rule: { kind: 'count', target: ALLOWANCE_TARGET_WON, sources: [{ from: 'signal', signal: 'moneyEarned' }] } },
  { id: 'festival_cheer', category: 'photo', title: '입실렌티의 함성', hint: '입실렌티 응원 단상에서 E로 함성을 외치세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: [{ from: 'key', key: CHEER_KEY }] } },
  { id: 'press_cub', category: 'photo', title: '고대신문 1면 기자', hint: '민주광장 학보사 게시판에서 취재를 받아 기사를 한 번 송고하세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: [{ from: 'key', key: PRESS_KEY }] } },
  { id: 'press_veteran', category: 'photo', title: '안암 특종 제조기', hint: '고대신문 기사를 세 번 송고하세요.', rewardWon: 2000, rule: { kind: 'count', target: 3, sources: [{ from: 'key', key: PRESS_KEY }] } },
  { id: 'speed_first', category: 'photo', title: '스피드 단속 첫 별점', hint: '안암 스피드 단속 구간 한 곳을 빠르게 지나 별을 하나 받으세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: speedStars } },
  { id: 'speed_legend', category: 'photo', title: '안암의 전설 드라이버', hint: '스피드 단속 ' + SPEED_TRAPS.length + '곳에서 별 ' + TOTAL_STARS + '개를 모두 받으세요.', rewardWon: 3000, rule: { kind: 'count', target: TOTAL_STARS, sources: speedStars } },
  { id: 'quiz_first', category: 'photo', title: '고대 상식 첫 정답', hint: '캠퍼스 바닥의 물음표 표식에서 E로 고대 상식 퀴즈를 풀어 한 문항을 맞히세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: quizSolved } },
  { id: 'quiz_half', category: 'photo', title: '안암 상식 절반 돌파', hint: '고대 상식 퀴즈에서 서로 다른 열 문항을 맞히세요.', rewardWon: 2000, rule: { kind: 'count', target: 10, sources: quizSolved } },
  { id: 'quiz_all', category: 'photo', title: '고대 상식 30문항 완독', hint: '고대 상식 퀴즈 ' + QUESTION_COUNT + '문항을 모두 맞히세요.', rewardWon: 4000, rule: { kind: 'count', target: QUESTION_COUNT, sources: quizSolved } },
  { id: 'club_fair_first', category: 'photo', title: '동아리 박람회 첫 구경', hint: '민주광장, 본관 앞, 중앙광장의 동아리 부스에서 E로 소개를 들어 보세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: boothsVisited } },
  { id: 'club_fair_all', category: 'photo', title: '동아리 박람회 올클리어', hint: '동아리 박람회 부스 ' + BOOTH_COUNT + '곳을 모두 둘러보세요.', rewardWon: 3000, rule: { kind: 'count', target: BOOTH_COUNT, sources: boothsVisited } },
  { id: 'runclub_first', category: 'photo', title: '러닝 크루 첫 별점', hint: '러닝 크루 출발 지점에서 E로 타임어택을 시작해 별을 하나 받으세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: runStars } },
  { id: 'runclub_ace', category: 'photo', title: '안암 러닝 크루 에이스', hint: '러닝 크루 ' + COURSES.length + '코스에서 별 ' + RUN_STARS + '개를 모두 받으세요.', rewardWon: 4000, rule: { kind: 'count', target: RUN_STARS, sources: runStars } },
  { id: 'drift_first', category: 'photo', title: '안암 드리프트 첫 별점', hint: '안암 드리프트 존 한 곳을 차로 미끄러지며 완주해 별을 하나 받으세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: driftStars } },
  { id: 'drift_king', category: 'photo', title: '안암 드리프트 킹', hint: '안암 드리프트 존 ' + DRIFT_ZONES.length + '곳에서 별 ' + DRIFT_STARS + '개를 모두 받으세요.', rewardWon: 4000, rule: { kind: 'count', target: DRIFT_STARS, sources: driftStars } },
  { id: 'taxi_streak', category: 'photo', title: '안암 콜택시 3연속 베테랑', hint: '안암 콜택시 손님을 세 번 연속으로 제시간에 모셔다드리세요.', rewardWon: 2000, rule: { kind: 'count', target: 3, sources: taxiStreak } },
  { id: 'taxi_master', category: 'photo', title: '안암 베스트 드라이버', hint: '안암 콜택시 운행을 모두 ' + TITLE_RIDES + '번 완료하세요.', rewardWon: 4000, rule: { kind: 'count', target: TITLE_RIDES, sources: taxiRides } },

  // ---- 밤과 계절 (12)
  { id: 'night_chamsari', category: 'night', title: '밤의 참살이길', hint: '해가 진 뒤 참살이길을 걸어 보세요.', rewardWon: 1000, rule: { kind: 'zone', zones: ZONES.chamsari, onFoot: true, night: NIGHT_LEVEL } },
  { id: 'main_hall_bell', category: 'night', title: '본관 정각 종소리', hint: '정각에 본관 가까이에서 종소리를 들어 보세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: [{ from: 'signal', signal: 'bellsHeard' }] } },
  { id: 'rain_campus', category: 'night', title: '빗속 캠퍼스 산책', hint: '비 오는 날 캠퍼스를 걸어 보세요.', rewardWon: 1000, rule: { kind: 'zone', zones: ZONES.campus, onFoot: true, rain: true } },
  { id: 'night_democracy', category: 'night', title: '민주광장의 밤', hint: '해가 진 뒤 민주광장에 들러 보세요.', rewardWon: 1000, rule: { kind: 'zone', zones: ZONES.democracyPlaza, night: NIGHT_LEVEL } },
  { id: 'anam_night_owl', category: 'night', title: '안암의 밤을 걷다', hint: '밤이 깊어지면 참살이길이나 민주광장에 들러 보세요.', rewardWon: 1000, rule: { kind: 'zone', zones: ZONES.nightWalk, night: DEEP_NIGHT_LEVEL } },
  { id: 'stall_first', category: 'night', title: '밤샘 야식 첫 한 입', hint: '안암 야식 포차에서 E로 야식을 하나 사 먹으세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: stallsTasted } },
  { id: 'stall_all', category: 'night', title: '안암 야식 미식가', hint: '야식 포차 ' + STALL_COUNT + '곳의 메뉴를 모두 맛보세요.', rewardWon: 2500, rule: { kind: 'count', target: STALL_COUNT, sources: stallsTasted } },
  { id: 'campus_clock_night', category: 'night', title: '밤의 캠퍼스 시계탑', hint: '해가 진 뒤 정문, 중앙광장, 민주광장, 하나스퀘어의 시계탑 가운데 한 곳에 가 보세요.', rewardWon: 1500, rule: { kind: 'zone', zones: ZONES.campusClocks, night: NIGHT_LEVEL } },
  { id: 'busking_tip_first', category: 'night', title: '버스킹 첫 앵콜 응원', hint: '비가 오지 않는 오후 3시부터 밤 11시 반까지, 버스킹 무대에서 E로 팁을 건네 보세요.', rewardWon: 1000, rule: { kind: 'count', target: 1, sources: stagesTipped } },
  { id: 'busking_tip_all', category: 'night', title: '안암 거리 음악 후원자', hint: '민주광장, 참살이길, 하나스퀘어의 버스킹 무대 ' + STAGE_COUNT + '곳에 모두 팁을 건네세요.', rewardWon: 3000, rule: { kind: 'count', target: STAGE_COUNT, sources: stagesTipped } },
  { id: 'smart_crosswalk_night', category: 'night', title: '밤길의 LED 바닥신호등', hint: '해가 진 뒤 LED 바닥신호등이 켜진 횡단보도에 가 보세요.', rewardWon: 1000, rule: { kind: 'zone', zones: ZONES.smartCrosswalks, night: NIGHT_LEVEL } },
  { id: 'rooftop_signs_night', category: 'night', title: '안암 야경 옥상 네온', hint: '해가 진 뒤 고려대로, 참살이길 양 끝, 안암오거리, 안암로의 옥상 간판 아래에 가 보세요.', rewardWon: 1000, rule: { kind: 'zone', zones: ZONES.rooftopSigns, night: NIGHT_LEVEL } },
];

export const milestoneById = (id: string): CodexMilestone | null => CODEX_MILESTONES.find((m) => m.id === id) ?? null;

export interface CodexRank {
  readonly title: string;
  /** Milestones needed. */
  readonly at: number;
  /** Paid once on reaching the title. */
  readonly bonusWon: number;
}

export const CODEX_RANKS: readonly CodexRank[] = [
  { title: '새내기 아기호랑이', at: 0, bonusWon: 0 },
  { title: '안암 통학러', at: 5, bonusWon: 1000 },
  { title: '참살이 터줏대감', at: 11, bonusWon: 2000 },
  { title: '민주광장 핵인싸', at: 18, bonusWon: 3000 },
  { title: '안암 전설 호랑이', at: 23, bonusWon: 5000 },
  { title: '안암의 전설', at: 32, bonusWon: 8000 },
  { title: '크림슨 마스터', at: 40, bonusWon: 12_000 },
  { title: '안암 레전드', at: 48, bonusWon: 15_000 },
  { title: '고대 백년 수호자', at: 56, bonusWon: 20_000 },
  { title: '고려대 불멸의 호랑이', at: 64, bonusWon: 25_000 },
  { title: '크림슨 안암의 영원한 전설', at: 72, bonusWon: 30_000 },
];

/** Index into CODEX_RANKS for a number of unlocked milestones. */
export function rankIndexFor(count: number): number {
  let best = 0;
  for (let i = 1; i < CODEX_RANKS.length; i++) if (count >= CODEX_RANKS[i]!.at) best = i;
  return best;
}
