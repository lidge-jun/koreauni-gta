/**
 * Places for the campus map that come from the modules that build them: the photo landmarks (안암 12경), the exits of the two
 * subway stations, the bus stops, the food stalls, the speed cameras, the notice boards, the places for jobs and sports, the stops of
 * the campus shuttle that can be ridden, the viewpoints, the places of the quiz, the tents of the club fair, the public bike stations,
 * the café terraces, the starts of the running club, the crimson food trucks, the panels of the history walk, the stages of the buskers,
 * the cat shelters, the pickup places of the delivery job, the drift zones, the sports grounds, the coffee kiosks, the payphones, the
 * stands of the call taxi, the crimson photo arches and the street murals.
 * The golden tiger statues and the lost things of the students are left out on purpose. They are there to be searched for, and a mark
 * would give them away.
 * No coordinate is written down here, so a landmark that moves takes its mark on the map with it.
 */
import type { SavePort } from '../contracts/save.ts';
import type { WorldQuery } from '../contracts/world.ts';
import { BEST_STREAK_KEY, countOf, DONE_KEY, PICKUP_HUBS } from '../gameplay/anam_delivery_express/catalog.ts';
import { DRIFT_ZONES, MAX_STARS as DRIFT_STARS, recordKey as driftKey, recordOf as driftRecord, starsOf as driftStars } from '../gameplay/anam_drift_zones/catalog.ts';
import { MAX_KMH, MAX_STARS, recordKey, SPEED_TRAPS, starsFor } from '../gameplay/anam_speed_traps/catalog.ts';
import { BEST_STREAK_KEY as TAXI_STREAK_KEY, countOf as countRides, DONE_KEY as TAXI_KEY, STANDS } from '../gameplay/anam_taxi_dispatch/catalog.ts';
import { BARISTA_KEY, JOB_SPOTS, PRESS_KEY, PRESS_SITE_KEY, PRESS_SITES, START_TEXT, STUDY_KEY, type JobKind } from '../gameplay/campus_jobs/catalog.ts';
import { countSolved, PROMPT_TEXT as QUIZ_PROMPT, QUESTION_COUNT, QUIZ_SPOTS, readMask as solvedMask, SOLVED_KEY } from '../gameplay/campus_quiz/catalog.ts';
import { clockText, COURSES, LIMIT_SHARE, recordKey as runKey, recordOf, STAR_WON, starsOf, tenthsOf, type Course } from '../gameplay/campus_running_club/catalog.ts';
import { PROMPT as RIDE_PROMPT, RIDES_KEY, ridesOf, STOPS } from '../gameplay/campus_shuttle_travel/catalog.ts';
import { HOOPS, SPORT_SPOTS, SPRINT, STAIRS, type SportSpot } from '../gameplay/campus_sports/catalog.ts';
import { ANAM_12_LANDMARKS, photoStampKey } from '../gameplay/photo_challenge/catalog.ts';
import { DISTRICT_LABELS, PATIO_SITES, type PatioSite } from '../places/anam_cafe_patios/sites.ts';
import { STALL_SITES, TASTED_KEY, tastedMask, won } from '../places/anam_food_stalls/sites.ts';
import { MURAL_SITES, pointOf as beforeMural, type MuralSite, type MuralZone } from '../places/anam_street_murals/sites.ts';
import { KIOSK_SITES, PAYPHONE_SITES } from '../places/anam_v4_props_b2/sites.ts';
import { BIKE_STATIONS } from '../places/campus_bike_stations/sites.ts';
import { BOARD_SITES, READ_KEY, readMask } from '../places/campus_boards/sites.ts';
import { BUSK_FROM_MIN, BUSK_TO_MIN, BUSKING_SITES, TIPPED_KEY, tippedMask } from '../places/campus_busking/sites.ts';
import { CATS } from '../places/campus_cat_shelters/cats.ts';
import { FED_KEY, fedMask, SHELTER_SITES } from '../places/campus_cat_shelters/sites.ts';
import { BOOTH_TEXTS } from '../places/campus_club_fair/booths.ts';
import { BOOTH_SITES, VISITED_KEY, visitedMask } from '../places/campus_club_fair/sites.ts';
import { HISTORY_SITES, READ_KEY as HISTORY_KEY, readMask as historyMask } from '../places/campus_history_walk/sites.ts';
import { HISTORY_STORIES } from '../places/campus_history_walk/stories.ts';
import { MODULE_NAME as MONUMENTS, MONUMENT_418_SITE } from '../places/campus_monuments/sites.ts';
import { PHOTO_FRAME_SITES } from '../places/campus_photo_frames/sites.ts';
import { PROP_SITES as SPORT_SITES } from '../places/campus_sports_craft/sites.ts';
import { LINES } from '../places/campus_transit/routes.ts';
import { LOOK_PROMPT, SEEN_KEY, seenMask, VIEW_SITES } from '../places/campus_viewpoints/sites.ts';
import { TRUCK_SITES, type PropZone } from '../places/ku_signature_props/sites.ts';
import type { StationId } from '../places/landmark_craft/subway_exits.ts';
import { clock } from './format.ts';

export type PoiGroup = 'photo12' | 'transit' | 'night' | 'campus';
export type PoiKind = 'photo' | 'exit' | 'stop' | 'stall' | 'speed' | 'board' | 'cafe' | 'study' | 'press' | 'sport' | 'shuttle' | 'view' | 'quiz' | 'club' | 'bike' | 'patio' | 'runclub' | 'truck' | 'history' | 'busking' | 'cat' | 'delivery' | 'drift' | 'arena' | 'coffee' | 'payphone' | 'taxi' | 'photo_frame' | 'mural';
export interface MapPoi {
  readonly id: string; readonly group: PoiGroup; readonly kind: PoiKind;
  readonly name: string; /** second line in the list */ readonly note: string;
  readonly x: number; readonly z: number;
  /** number of a subway exit, drawn on its seal */ readonly number: string | null;
  /** further words the search finds it by */ readonly words: readonly string[];
}
export const POI_GROUPS: Readonly<Record<PoiGroup, string>> = { photo12: '안암 12경', transit: '교통(역·정류장)', night: '야식·단속', campus: '게시판·활동' };

/** The twelve photo landmarks. One that a module of its own builds stands where that module puts it. */
export function photoPois(): MapPoi[] {
  return ANAM_12_LANDMARKS.map((l): MapPoi => {
    const built = l.worldRef === `${MONUMENTS}/${MONUMENT_418_SITE.id}` ? MONUMENT_418_SITE : null;
    return { id: l.id, group: 'photo12', kind: 'photo', name: l.name, note: l.district, x: built?.x ?? l.at[0], z: built?.z ?? l.at[1], number: null, words: [l.shortName, l.district, POI_GROUPS.photo12] };
  });
}
type Progress = Readonly<Record<string, unknown>>;
/** A stored value as an amount. Whatever no game could have written counts as nothing. */
const amount = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
/** Counters of the saved game, none when it is missing or damaged. */
const progressIn = (save: Pick<SavePort, 'read'>): Progress => { try { const r = save.read(); return r.status === 'ok' ? r.save.progress ?? {} : {}; } catch { return {}; /* the store may be blocked, and the map opens without it */ } };
const stamps = (progress: Progress): Set<string> => new Set(ANAM_12_LANDMARKS.filter((l) => amount(progress[photoStampKey(l.id)]) > 0).map((l) => l.id));
/** Ids of the landmarks whose stamp is in the saved game. */
export const stampedIn = (save: Pick<SavePort, 'read'>): Set<string> => stamps(progressIn(save));

const STATIONS: Readonly<Record<StationId, { name: string; exits: number }>> = { anam: { name: '안암역', exits: 4 }, korea_univ: { name: '고려대역', exits: 6 } };
/**
 * Exits of 안암역 and 고려대역. landmark_craft finds them among the points of the map by the same rule and then moves each canopy
 * aside until it stands clear of road and stairs. The map leads to the stairs themselves, which landmark_craft keeps as rawX and rawZ.
 */
export function exitPois(world: Pick<WorldQuery, 'points'>): MapPoi[] {
  const found = new Map<string, MapPoi>();
  for (const p of world.points) {
    const ref = p.kind === 'subway_entrance' ? p.ref?.trim() ?? '' : '', station: StationId = p.position.x < 0 ? 'anam' : 'korea_univ', { name, exits } = STATIONS[station], id = `subway_${station}_${ref}`;
    if (!/^[1-9]$/.test(ref) || Number(ref) > exits || found.has(id)) continue;
    found.set(id, { id, group: 'transit', kind: 'exit', name: `${name} ${ref}번 출구`, note: '지하철 6호선', x: p.position.x, z: p.position.z, number: ref, words: ['지하철 6호선'] });
  }
  return [...found.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}
/** Stops of the campus shuttle and the buses 273 and 144. Lines that halt at the same kerb share one mark, under the name that says most. */
export function stopPois(): MapPoi[] {
  const kerbs = new Map<string, { id: string; name: string; at: readonly [number, number]; lines: string[]; words: string[] }>();
  for (const l of LINES) for (const s of l.stops) {
    const line = /\d+번/.exec(l.label)?.[0] ?? '셔틀', key = s.at.join(), k = kerbs.get(key);
    if (!k) { kerbs.set(key, { id: `stop_${l.id}_${s.id}`, name: s.name, at: s.at, lines: [line], words: [l.label, s.name] }); continue; }
    if (s.name.length > k.name.length) k.name = s.name;
    if (!k.lines.includes(line)) k.lines.push(line);
    k.words.push(l.label, s.name);
  }
  return [...kerbs.values()].map((k): MapPoi => ({ id: k.id, group: 'transit', kind: 'stop', name: `${k.name} 정류장`, note: `${k.lines.join(' · ')} 버스`, x: k.at[0], z: k.at[1], number: null, words: k.words }));
}

const JOBS: Readonly<Record<JobKind, { kind: PoiKind; note: string; words: readonly string[]; key: string; count: (n: number) => string }>> = {
  barista: { kind: 'cafe', note: '바리스타 알바', words: ['캠퍼스 알바', '카페'], key: BARISTA_KEY, count: (n) => `근무 ${n}회` },
  study: { kind: 'study', note: '시험기간 공부', words: ['집중 공부'], key: STUDY_KEY, count: (n) => `공부 ${n}회` },
  press: { kind: 'press', note: '학보사 기자 알바', words: ['캠퍼스 알바', '고대신문', '취재'], key: PRESS_KEY, count: (n) => `기사 ${n}건` },
};
const stallId = (id: string): string => `stall_${id}`, trapId = (id: string): string => `speedtrap_${id}`, boardId = (id: string): string => `board_${id}`, jobId = (id: string): string => `job_${id}`, pressId = (id: string): string => `press_${id}`, sportId = (id: string): string => `sport_${id}`;
const rideId = (id: string): string => `shuttle_${id}`, viewId = (id: string): string => `view_${id}`, quizId = (id: string): string => `quiz_${id}`, clubId = (id: string): string => `club_${id}`, bikeId = (id: string): string => `bike_${id}`, runId = (id: string): string => `runclub_${id}`;
const historyId = (id: string): string => `history_${id}`, buskingId = (id: string): string => `busking_${id}`, catId = (id: string): string => `cat_${id}`, deliveryId = (id: string): string => `delivery_${id}`, driftId = (id: string): string => `driftzone_${id}`;
/** The five food stalls. */
export const stallPois = (): MapPoi[] => STALL_SITES.map((s) => ({ id: stallId(s.id), group: 'night', kind: 'stall', name: s.label, note: `${s.menu} ${won(s.priceWon)}`, x: s.x, z: s.z, number: null, words: [s.menu, s.place, '안암 야식 포차'] }));
/** The six speed cameras, each at the middle of its gate on the road, where a car has to pass. */
export const speedPois = (): MapPoi[] => SPEED_TRAPS.map((t) => ({ id: trapId(t.id), group: 'night', kind: 'speed', name: t.name, note: `스피드 단속 ${t.starsKmh.join('/')}km/h`, x: t.at[0], z: t.at[1], number: null, words: ['스피드 단속', '과속 단속 카메라'] }));
/** The eight notice boards. */
export const boardPois = (): MapPoi[] => BOARD_SITES.map((s) => ({ id: boardId(s.id), group: 'campus', kind: 'board', name: `${s.label} 게시판`, note: '고대 게시판', x: s.x, z: s.z, number: null, words: ['고대 게시판', '대자보'] }));
/** Where a job or a study session begins, where the student paper sends its reporters, and the three sports challenges. */
export const activityPois = (): MapPoi[] => [
  ...JOB_SPOTS.map((s): MapPoi => { const j = JOBS[s.kind]; return { id: jobId(s.id), group: 'campus', kind: j.kind, name: s.label, note: j.note, x: s.at[0], z: s.at[1], number: null, words: [j.note, START_TEXT[s.kind], ...j.words] }; }),
  ...PRESS_SITES.map((s): MapPoi => ({ id: pressId(s.id), group: 'campus', kind: 'press', name: `${s.name} 취재 현장`, note: '학보사 취재', x: s.at[0], z: s.at[1], number: null, words: ['학보사 취재', '고대신문', '캠퍼스 알바'] })),
  ...SPORT_SPOTS.map((s): MapPoi => ({ id: sportId(s.kind), group: 'campus', kind: 'sport', name: s.title, note: s.place, x: s.at[0], z: s.at[1], number: null, words: [s.place, s.offer, '캠퍼스 운동', '체육'] })),
];
/**
 * The six stops where the player boards the campus shuttle. They belong to the campus layer. The transit layer holds the stops of the
 * scheduled lines and is ticked when the map opens.
 */
export const shuttlePois = (): MapPoi[] => STOPS.map((s) => ({ id: rideId(s.id), group: 'campus', kind: 'shuttle', name: `${s.name} 셔틀 정류장`, note: '고대 순환 셔틀', x: s.at[0], z: s.at[1], number: null, words: ['고대 순환 셔틀', RIDE_PROMPT, s.short, s.place] }));
/** The five viewpoints. */
export const viewPois = (): MapPoi[] => VIEW_SITES.map((s) => ({ id: viewId(s.id), group: 'campus', kind: 'view', name: s.name, note: '캠퍼스 전망대', x: s.x, z: s.z, number: null, words: ['캠퍼스 전망대', LOOK_PROMPT, s.towards] }));
/** The four places of the quiz. */
export const quizPois = (): MapPoi[] => QUIZ_SPOTS.map((s) => ({ id: quizId(s.id), group: 'campus', kind: 'quiz', name: `${s.label} 퀴즈`, note: '고대 상식 퀴즈', x: s.at[0], z: s.at[1], number: null, words: ['고대 상식 퀴즈', QUIZ_PROMPT] }));
/** The six tents of the club fair, under the names on their banners. */
export const clubPois = (): MapPoi[] => BOOTH_SITES.map((s) => { const text = BOOTH_TEXTS.find((t) => t.id === s.id)!; return { id: clubId(s.id), group: 'campus', kind: 'club', name: text.name, note: `${text.kind} · ${s.place}`, x: s.x, z: s.z, number: null, words: ['동아리 박람회', text.name, text.kind, s.place] }; });
/** The six stations of the public bikes. */
export const bikePois = (): MapPoi[] => BIKE_STATIONS.map((s) => ({ id: bikeId(s.id), group: 'campus', kind: 'bike', name: `${s.number} ${s.name}`, note: `서울자전거 따릉이 · ${s.place}`, x: s.x, z: s.z, number: null, words: ['따릉이', '서울자전거', '자전거 대여소', s.number, s.name] }));
/** Terraces of one district are numbered in the order of their catalogue. Without that they would share a name, in 참살이길 also with the café that has a job. */
function patioName(s: PatioSite): string { const all = PATIO_SITES.filter((q) => q.district === s.district), name = `${DISTRICT_LABELS[s.district]} 카페 테라스`; return all.length > 1 ? `${name} ${all.indexOf(s) + 1}` : name; }
/** The ten café terraces. */
export const patioPois = (): MapPoi[] => PATIO_SITES.map((s) => ({ id: s.id, group: 'campus', kind: 'patio', name: patioName(s), note: `${s.street} · 야외석`, x: s.x, z: s.z, number: null, words: ['카페', '테라스', '안암 카페', DISTRICT_LABELS[s.district], s.street] }));
/** Where the three courses of the running club start. */
export const runClubPois = (): MapPoi[] => COURSES.map((c) => ({ id: runId(c.id), group: 'campus', kind: 'runclub', name: c.name, note: `러닝 크루 · ${c.lengthM}m · ${c.place}`, x: c.start[0], z: c.start[1], number: null, words: ['러닝', '러닝 크루', '타임어택', c.name, c.place] }));
const TRUCK_PLACES: Readonly<Partial<Record<PropZone, string>>> = { minju_plaza: '민주광장', hana_square: '하나스퀘어' };
/** The two crimson food trucks, named after the square they stand on. */
export const truckPois = (): MapPoi[] => TRUCK_SITES.map((s) => ({ id: s.id, group: 'campus', kind: 'truck', name: `${TRUCK_PLACES[s.zone] ?? s.label} 크림슨 푸드트럭`, note: `${s.label} · 크림슨 푸드트럭`, x: s.x, z: s.z, number: null, words: ['푸드트럭', '크림슨 푸드트럭', '트럭', s.label] }));
/** The six panels of the history walk. The name begins with 역사, because ㅇㅅ fits so many places that a mere search word would fall off the end of the results. */
export const historyPois = (): MapPoi[] => HISTORY_SITES.map((s) => { const story = HISTORY_STORIES.find((t) => t.id === s.id)!; return { id: historyId(s.id), group: 'campus', kind: 'history', name: `역사 산책 ${s.year}`, note: `${story.title} · ${s.place}`, x: s.x, z: s.z, number: null, words: ['고대 120년 역사 산책', '역사 패널', s.year, story.title, s.place] }; });
/** The three stages of the buskers, with the song and the hours in which they play. */
export const buskingPois = (): MapPoi[] => BUSKING_SITES.map((s) => ({ id: buskingId(s.id), group: 'campus', kind: 'busking', name: s.label, note: `${s.song} · 공연 ${clock(BUSK_FROM_MIN)}~${clock(BUSK_TO_MIN)}`, x: s.x, z: s.z, number: null, words: ['버스킹', '어쿠스틱 버스킹', '공연', s.song, s.style] }));
/** The five cat shelters, each with the cat that lives there. */
export const catPois = (): MapPoi[] => SHELTER_SITES.map((s) => { const cat = CATS.find((c) => c.id === s.id)!; return { id: catId(s.id), group: 'campus', kind: 'cat', name: s.name, note: `고양이 급식소 · ${cat.name} · ${s.place}`, x: s.x, z: s.z, number: null, words: ['고양이', '고양이 급식소', '급식소', cat.name, s.place] }; });
/** The three places where the delivery job hands out its orders. */
export const deliveryPois = (): MapPoi[] => PICKUP_HUBS.map((s) => ({ id: deliveryId(s.id), group: 'campus', kind: 'delivery', name: s.label, note: '안암 배달 알바', x: s.at[0], z: s.at[1], number: null, words: ['배달', '안암 배달 알바', '픽업존'] }));
/** The four drift zones, each at its first gate, where a run can begin. */
export const driftPois = (): MapPoi[] => DRIFT_ZONES.map((z) => ({ id: driftId(z.id), group: 'campus', kind: 'drift', name: z.name, note: `드리프트 존 · ${z.place} · ${z.goals.join('/')}점`, x: z.points[0]![0], z: z.points[0]![1], number: null, words: ['안암 드리프트 존', '드리프트', '체커 플래그', '레이싱', z.place] }));
/** Labels of the catalogues below begin with the place and go on with where exactly the thing stands there. */
const placeIn = (label: string): string => label.split(/[\s,]/, 1)[0]!;
/** The three sports grounds. The first piece of equipment of a ground stands for all of it, and the search finds the ground by every other piece too. */
export const arenaPois = (): MapPoi[] => [...new Set(SPORT_SITES.map((s) => s.zone))].map((zone): MapPoi => { const all = SPORT_SITES.filter((s) => s.zone === zone), s = all[0]!; return { id: `arena_${zone}`, group: 'campus', kind: 'arena', name: `${placeIn(s.label)} 체육시설`, note: `캠퍼스 체육시설 · ${s.label}`, x: s.x, z: s.z, number: null, words: ['캠퍼스 체육시설', '스포츠', '경기장', ...all.map((q) => q.label)] }; });
/** The three coffee kiosks on the street. */
export const coffeePois = (): MapPoi[] => KIOSK_SITES.map((s) => ({ id: s.id, group: 'campus', kind: 'coffee', name: `${placeIn(s.label)} 커피 키오스크`, note: s.label, x: s.x, z: s.z, number: null, words: ['길거리 커피 키오스크', s.label] }));
/** The four payphone booths. */
export const payphonePois = (): MapPoi[] => PAYPHONE_SITES.map((s) => ({ id: s.id, group: 'campus', kind: 'payphone', name: `${placeIn(s.label)} 공중전화 부스`, note: s.label, x: s.x, z: s.z, number: null, words: ['공중전화 박스', s.label] }));
const taxiId = (id: string): string => `taxi_${id}`, frameId = (id: string): string => `photoframe_${id}`, muralId = (id: string): string => `mural_${id}`;
/** The four stands where passengers of the call taxi wait. A car has to stop there, so the mark is on the road like that of a speed camera. The other stops are destinations and named by the passenger. */
export const taxiPois = (): MapPoi[] => STANDS.map((s) => ({ id: taxiId(s.id), group: 'campus', kind: 'taxi', name: `${s.label} 택시 승차장`, note: '안암 콜택시', x: s.at[0], z: s.at[1], number: null, words: ['안암 콜택시', '콜택시 승차장', '택시 승차장', s.label] }));
/** The four crimson photo arches, each with the landmark that stands behind it in the picture. */
export const photoFramePois = (): MapPoi[] => PHOTO_FRAME_SITES.map((s) => ({ id: frameId(s.id), group: 'campus', kind: 'photo_frame', name: `${s.title} 포토 아치`, note: `크림슨 포토 아치 · 배경 ${s.view.name}`, x: s.x, z: s.z, number: null, words: ['크림슨 포토 아치', '포토존', s.title, s.view.name] }));
const MURAL_PLACES: Readonly<Record<MuralZone, string>> = { chamsari: DISTRICT_LABELS.chamsari, beophu: DISTRICT_LABELS.beophu, godae_front: DISTRICT_LABELS.godae_ap, campus_edge: '캠퍼스' };
/** Murals of one zone are numbered in the order of their catalogue, like the terraces. */
const muralName = (s: MuralSite): string => `${MURAL_PLACES[s.zone]} 벽화 ${MURAL_SITES.filter((q) => q.zone === s.zone).indexOf(s) + 1}`;
/** Metres from the wall to the mark. A mural lies on the outline of its building, and what lies in there is marked at the nearest street, up to ten metres off. */
const MURAL_FRONT_M = 1;
/** The ten street murals, each with the wall it is painted on. The mark lies on the pavement right before the paint. */
export const muralPois = (): MapPoi[] => MURAL_SITES.map((s) => { const [x, z] = beforeMural(s, 0, MURAL_FRONT_M); return { id: muralId(s.id), group: 'campus', kind: 'mural', name: muralName(s), note: `안암 거리 벽화 · ${s.label}`, x, z, number: null, words: ['안암 거리 벽화', `${MURAL_PLACES[s.zone]} 벽화`, s.label] }; });
export const mapPois = (world: Pick<WorldQuery, 'points'>): MapPoi[] => [...photoPois(), ...exitPois(world), ...stopPois(), ...stallPois(), ...speedPois(), ...boardPois(), ...activityPois(), ...shuttlePois(), ...viewPois(), ...quizPois(), ...clubPois(), ...bikePois(), ...patioPois(), ...historyPois(), ...buskingPois(), ...catPois(), ...deliveryPois(), ...driftPois(), ...arenaPois(), ...coffeePois(), ...payphonePois(), ...taxiPois(), ...photoFramePois(), ...muralPois(), ...runClubPois(), ...truckPois()].filter((p) => Number.isFinite(p.x) && Number.isFinite(p.z));

/** What the saved game says about a place. */
export interface PoiState { /** drawn with a golden edge */ readonly done: boolean; /** the same in words */ readonly text: string; /** of a speed camera, 0 to 3 */ readonly stars?: number }
function sportRecord(s: SportSpot, v: number): string | null {
  if (s.kind === 'hoops') return v >= 1 ? `최고 ${Math.min(HOOPS.shots.length, Math.floor(v))}/${HOOPS.shots.length}골` : null;
  if (s.kind === 'sprint') return v > 0 && v <= SPRINT.limitS ? `최고 ${v.toFixed(2)}초` : null;
  return v >= STAIRS.goal ? `최고 ${Math.floor(v)}계단` : null;
}
/** Best time on a course and its stars. A run that takes too long is broken off, so a slower time than that is no record. A finish below bronze counts without a star. */
function runState(c: Course, v: unknown): PoiState {
  const best = recordOf(v as number | undefined); if (best === null || best > tenthsOf(c.bronzeS * LIMIT_SHARE)) return { done: false, text: '미도전' };
  const stars = starsOf(c, best); return { done: stars === STAR_WON.length - 1, text: `${stars > 0 ? `${'★'.repeat(stars)} ` : ''}최고 ${clockText(best)}` };
}
/** A counter of the deliveries. A number too large to have been counted one by one is damaged and counts as nothing. */
const tally = (v: unknown): number => { const n = countOf(v); return Number.isSafeInteger(n) ? n : 0; };
/** A counter of the call taxi. The game writes whole numbers up to a limit, so a value that its own count would change is damaged and counts as nothing. */
const rideCount = (v: unknown): number => { const n = countRides(v); return n === v ? n : 0; };
/** State of every place that has one, by its id on the map. Exits, stops, bike stations, terraces, food trucks, sports grounds, coffee kiosks, payphones, photo arches and murals have none. */
export function statesIn(save: Pick<SavePort, 'read'>): Map<string, PoiState> {
  const p = progressIn(save), out = new Map<string, PoiState>(), stamped = stamps(p), tasted = tastedMask(p[TASTED_KEY]), read = readMask(p[READ_KEY]);
  for (const l of ANAM_12_LANDMARKS) { const done = stamped.has(l.id); out.set(l.id, { done, text: done ? '촬영 완료' : '미촬영' }); }
  for (const s of STALL_SITES) { const done = (tasted & (1 << s.index)) !== 0; out.set(stallId(s.id), { done, text: done ? '시식 완료' : '미시식' }); }
  for (const t of SPEED_TRAPS) {
    const best = Math.min(MAX_KMH * 10, Math.round(amount(p[recordKey(t.id)]))), stars = starsFor(t, best);
    out.set(trapId(t.id), { done: stars === MAX_STARS, stars, text: `${'★'.repeat(stars)}${'☆'.repeat(MAX_STARS - stars)} ${best > 0 ? `최고 ${(best / 10).toFixed(1)}km/h` : '기록 없음'}` });
  }
  for (const s of BOARD_SITES) { const done = (read & (1 << s.index)) !== 0; out.set(boardId(s.id), { done, text: done ? '열람 완료' : '미열람' }); }
  for (const s of JOB_SPOTS) { const n = Math.floor(amount(p[JOBS[s.kind].key])); out.set(jobId(s.id), { done: n > 0, text: n > 0 ? JOBS[s.kind].count(n) : '아직 안 함' }); }
  // The save keeps the open assignment alone, so a site is never done. It is the one to go to or it is not.
  PRESS_SITES.forEach((s, i) => { out.set(pressId(s.id), { done: false, text: p[PRESS_SITE_KEY] === i + 1 ? '지금 맡은 취재' : '배정 없음' }); });
  for (const s of SPORT_SPOTS) { const record = sportRecord(s, amount(p[s.progressKey])); out.set(sportId(s.kind), { done: record !== null, text: record ?? '기록 없음' }); }
  // The save counts rides and not stops, and riding is never finished, so a stop has no golden edge.
  const rides = ridesOf(amount(p[RIDES_KEY])), seen = seenMask(p[SEEN_KEY]), solved = countSolved(solvedMask(p[SOLVED_KEY]));
  for (const s of STOPS) out.set(rideId(s.id), { done: false, text: `탑승 ${rides}회` });
  for (const s of VIEW_SITES) { const done = (seen & (1 << s.index)) !== 0; out.set(viewId(s.id), { done, text: done ? '감상 완료' : '미감상' }); }
  const visited = visitedMask(p[VISITED_KEY]);
  for (const s of BOOTH_SITES) { const done = (visited & (1 << s.index)) !== 0; out.set(clubId(s.id), { done, text: done ? '방문 완료' : '미방문' }); }
  // Every place asks from the same twenty questions, so all four are done together.
  for (const s of QUIZ_SPOTS) out.set(quizId(s.id), { done: solved === QUESTION_COUNT, text: `맞힌 문항 ${solved}/${QUESTION_COUNT}` });
  for (const c of COURSES) out.set(runId(c.id), runState(c, p[runKey(c.id)]));
  const panels = historyMask(p[HISTORY_KEY]), tipped = tippedMask(p[TIPPED_KEY]), fed = fedMask(p[FED_KEY]);
  for (const s of HISTORY_SITES) { const done = (panels & (1 << s.index)) !== 0; out.set(historyId(s.id), { done, text: done ? '읽음' : '안 읽음' }); }
  for (const s of BUSKING_SITES) { const done = (tipped & (1 << s.index)) !== 0; out.set(buskingId(s.id), { done, text: done ? '응원 완료' : '미응원' }); }
  for (const s of SHELTER_SITES) { const done = (fed & (1 << s.index)) !== 0; out.set(catId(s.id), { done, text: done ? '돌봄 완료' : '돌봄 전' }); }
  for (const z of DRIFT_ZONES) { const best = driftRecord(p[driftKey(z.id)]), stars = driftStars(z, best); out.set(driftId(z.id), { done: stars === DRIFT_STARS, text: `${'★'.repeat(stars)}${'☆'.repeat(DRIFT_STARS - stars)} ${best > 0 ? `최고 ${best}점` : '기록 없음'}` }); }
  // Like the rides of the shuttle, deliveries are counted together and never finished, so a pickup place has no golden edge.
  const delivered = `완료 ${tally(p[DONE_KEY])}건 · 최고 ${tally(p[BEST_STREAK_KEY])}연속`;
  for (const s of PICKUP_HUBS) out.set(deliveryId(s.id), { done: false, text: delivered });
  const driven = rideCount(p[TAXI_KEY]), streak = rideCount(p[TAXI_STREAK_KEY]);
  for (const s of STANDS) out.set(taxiId(s.id), { done: false, text: driven > 0 || streak > 0 ? `완료 ${driven}건 · 최고 ${streak}연속` : '기록 없음' });
  return out;
}

const INITIALS = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', FINALS = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
/** Number of a syllable among 가..힣, or -1. */
const syllable = (c: string | undefined): number => { const n = (c?.charCodeAt(0) ?? 0) - 0xac00; return n >= 0 && n < 11172 ? n : -1; };
const initial = (c: string | undefined): string | null => { const n = syllable(c); return n < 0 ? null : INITIALS[Math.floor(n / 588)]!; };
export const plain = (s: string): string => s.normalize('NFC').toLowerCase().replace(/[\s·.,()\-_/'"]/g, '');
/** Whether the query stands at a place of the text. The last syllable may still be half typed: 아 and 암 both lead to 아마. */
function standsAt(text: string, query: string, at: number): boolean {
  for (let i = 0; i < query.length; i++) {
    const q = query[i]!, t = text[at + i]; if (q === t) continue; if (t === undefined) return false;
    if (INITIALS.includes(q)) { if (initial(t) === q) continue; return false; }
    const a = syllable(q), b = syllable(t); if (i < query.length - 1 || a < 0 || b < 0) return false;
    const end = a % 28; if (end === 0) return a === b - (b % 28);
    return a - end === b && initial(text[at + i + 1]) === FINALS[end];
  }
  return true;
}
/** Position of a query in a text, both without spaces and marks, or -1. Initials such as ㅈㅇㄷㅅㄱ find 중앙도서관. */
export function indexIn(text: string, query: string): number {
  const t = plain(text), q = plain(query); if (!q) return -1;
  for (let i = 0; i + q.length <= t.length; i++) if (standsAt(t, q, i)) return i;
  return -1;
}
/**
 * Best first: the exact name, then names that begin with the query, contain it, and those another word leads to. In a tie the places
 * themselves come before what there is to do at them (late), and nearer ones before those further away.
 */
export function search<T extends { label: string; words?: readonly string[]; d: number; late?: boolean }>(all: readonly T[], query: string): T[] {
  const q = plain(query);
  return all.flatMap((v) => {
    const i = indexIn(v.label, q), rank = plain(v.label) === q ? 0 : i === 0 ? 1 : i > 0 ? 2 : v.words?.some((w) => indexIn(w, q) >= 0) ? 3 : -1;
    return rank < 0 ? [] : [{ v, rank }];
  }).sort((a, b) => a.rank - b.rank || Number(a.v.late ?? false) - Number(b.v.late ?? false) || a.v.d - b.v.d).map((r) => r.v);
}
