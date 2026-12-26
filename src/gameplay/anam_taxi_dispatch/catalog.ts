import type { Spot } from '../content.ts';

/**
 * 안암 콜택시: the stops, the twelve rides, what they pay and how SaveV1 remembers them.
 *
 * Every stop lies on a drivable road of public/data/world.json, along its right-hand kerb, so that a parked car leaves the middle of the road free.
 * tests/gameplay/anam_taxi_dispatch.test.ts measures each of them against the map, the street furniture and the other modules.
 */
export const MODULE_NAME = 'anam_taxi_dispatch';

/**
 * Keys that this module keeps in SaveV1.progress:
 *   taxi.done         passengers who arrived
 *   taxi.bestStreak   most rides in a row without a failed or abandoned one
 *   taxi.earned       won that all rides together have paid, the bonus included
 */
export const DONE_KEY = 'taxi.done';
export const BEST_STREAK_KEY = 'taxi.bestStreak';
export const EARNED_KEY = 'taxi.earned';
/** Reasons of 'money.changed'. */
export const PAY_REASON = 'taxi:fare';
export const TITLE_REASON = 'taxi:title';

export const TITLE = '안암 베스트 드라이버';
/** Rides that bring the title, and won that come with it once. */
export const TITLE_RIDES = 10;
export const TITLE_WON = 8000;

/** Cars that a passenger gets into. */
export const TAXI_CARS = ['taxi', 'sedan', 'hatchback', 'suv', 'van'] as const;
export const isTaxiCar = (archetype: string): boolean => (TAXI_CARS as readonly string[]).includes(archetype);

/** From the middle of the car to the stop, metres. */
export const STOP_RADIUS_M = 5;
/** Doors open up to this speed, m/s. */
export const STOP_SPEED = 3;
/** Whoever drives on another level is out of reach, metres. */
export const FLOOR_M = 2.4;
/** Marks on the road are drawn up to this distance from the camera, metres on the ground plane. */
export const CULL_DISTANCE_M = 120;
/** Seconds that the passenger waits alone in the car. */
export const LEAVE_S = 8;
/** Seconds that the receipt stays on screen. */
export const RECEIPT_S = 5;

/** What the stops keep clear of, metres. The tests measure it. */
export const MIN_GATE_CLEARANCE_M = 40;
export const MIN_DELIVERY_CLEARANCE_M = 14;
export const MIN_SHUTTLE_CLEARANCE_M = 18;

export type StandId = 'main_gate' | 'anam_station' | 'korea_univ_station' | 'anam_hospital';
export type StopId = StandId | 'hana_square' | 'beophu' | 'chamsari' | 'hwajeong';

export interface TaxiStop {
  readonly id: StopId;
  readonly label: string;
  /** Road of world.json. */
  readonly roadId: string;
  /** Middle of the parked car. */
  readonly at: Spot;
  /** Where the car points, radians: along the lane. */
  readonly yaw: number;
  /** Foot of the sign beside the road, and the raised pavement below it, metres. */
  readonly sign: Spot;
  readonly signLift: number;
}

/** KERB_HEIGHT of src/city/core/data.ts. */
const KERB = 0.13;

export const TAXI_STOPS: readonly TaxiStop[] = [
  { id: 'main_gate', label: '고려대 정문 앞', roadId: '218975372', at: [9.4, 31.5], yaw: 2.452, sign: [5.15, 31.87], signLift: KERB },
  { id: 'anam_station', label: '안암역 앞', roadId: '518705249', at: [-400.6, 222.2], yaw: -1.552, sign: [-401.56, 223.9], signLift: KERB },
  { id: 'korea_univ_station', label: '고려대역 앞', roadId: '1395426740', at: [193.2, -184.1], yaw: -2.927, sign: [192.08, -180.79], signLift: KERB },
  { id: 'anam_hospital', label: '고대안암병원 입구', roadId: '1496600603', at: [-722.1, 213.6], yaw: 1.579, sign: [-724.11, 211.82], signLift: KERB },
  { id: 'hana_square', label: '하나스퀘어 앞', roadId: '351823752', at: [-688.1, 318.5], yaw: 2.079, sign: [-690.72, 317.9], signLift: 0 },
  { id: 'beophu', label: '법후 북악산로', roadId: '26628718', at: [-77.1, -356.6], yaw: 1.972, sign: [-78.72, -359.16], signLift: KERB },
  { id: 'chamsari', label: '참살이길 초입', roadId: '378331073#2', at: [-401, 269.7], yaw: 3.116, sign: [-402.72, 266.65], signLift: 0 },
  { id: 'hwajeong', label: '화정체육관 진입로', roadId: '393234303', at: [-742.4, -437.5], yaw: -2.27, sign: [-742.03, -434.84], signLift: 0 },
];
/** Passengers wait at the first four. All eight are destinations. */
export const STANDS = TAXI_STOPS.slice(0, 4) as readonly (TaxiStop & { readonly id: StandId })[];

export interface TaxiRide {
  readonly id: string;
  readonly from: StandId;
  readonly to: StopId;
  readonly passenger: string;
  /** Said when the door closes. */
  readonly line: string;
  readonly thanks: string;
  /** Won for any arrival in time. */
  readonly basePay: number;
  /** Most won for the time that is left. */
  readonly tipMax: number;
  /** Time limit in seconds. A calm driver at 47 km/h on the real physics needs 60 to 75 % of it, and the test drives every ride. */
  readonly limitS: number;
  /** Hours of the day in which this passenger waits, from and to. It may pass midnight. */
  readonly hours: readonly [from: number, to: number];
}

export const TAXI_RIDES: readonly TaxiRide[] = [
  { id: 'gate_freshman', from: 'main_gate', to: 'hana_square', passenger: '지각한 새내기', line: '1교시가 하나스퀘어예요! 출석 부르기 전에만 도착하면 돼요.', thanks: '살았다! 아직 출석 안 불렀대요.', basePay: 3500, tipMax: 1500, limitS: 120, hours: [7, 12] },
  { id: 'gate_professor', from: 'main_gate', to: 'beophu', passenger: '세미나 가는 교수님', line: '법후에서 세미나가 있는데 발표자가 접니다. 잘 부탁해요.', thanks: '덕분에 발표 자료 한 번 더 봤습니다.', basePay: 2500, tipMax: 1000, limitS: 85, hours: [10, 19] },
  { id: 'gate_assistant', from: 'main_gate', to: 'korea_univ_station', passenger: '막차 타는 조교', line: '채점하다 보니 이 시간이네요. 고려대역 막차 좀 잡아 주세요.', thanks: '막차 탔어요! 채점은 내일 할래요.', basePay: 2000, tipMax: 800, limitS: 50, hours: [19, 7] },
  { id: 'station_alumna', from: 'anam_station', to: 'main_gate', passenger: '십 년 만에 온 동문 선배', line: '정문에서 동기들이 기다려요. 길이 참 많이 변했네요.', thanks: '정문은 그대로네요. 고마워요, 후배님.', basePay: 3000, tipMax: 1200, limitS: 65, hours: [9, 17] },
  { id: 'station_captain', from: 'anam_station', to: 'hwajeong', passenger: '농구 동아리 주장', line: '화정체육관 대관이 곧 시작이에요. 공은 제가 안고 탈게요.', thanks: '몸 풀 시간까지 벌었네요!', basePay: 3500, tipMax: 1500, limitS: 140, hours: [15, 22] },
  { id: 'station_graduate', from: 'anam_station', to: 'hana_square', passenger: '밤샘 대학원생', line: '커피 사러 나왔는데 실험이 곧 끝나요. 하나스퀘어로 가 주세요.', thanks: '시료가 무사해요. 저도 무사하고요.', basePay: 2500, tipMax: 1000, limitS: 70, hours: [20, 10] },
  { id: 'lyceum_visitor', from: 'korea_univ_station', to: 'anam_hospital', passenger: '병원 방문객', line: '할머니 면회 시간이 얼마 안 남았어요. 꽃이 눌리지 않게 부탁드려요.', thanks: '꽃도 그대로예요. 정말 고맙습니다.', basePay: 4000, tipMax: 1500, limitS: 155, hours: [9, 18] },
  { id: 'lyceum_senior', from: 'korea_univ_station', to: 'beophu', passenger: '밥 사러 온 법대 선배', line: '후배들 밥 사 주기로 했는데 제가 제일 늦었어요.', thanks: '이제 지갑만 무사하면 되겠네요.', basePay: 2500, tipMax: 1000, limitS: 85, hours: [11, 21] },
  { id: 'lyceum_treasurer', from: 'korea_univ_station', to: 'chamsari', passenger: '뒤풀이 총무', line: '참살이길 예약이 제 이름인데 다들 문 앞에 서 있대요.', thanks: '예약 살렸어요! 기사님도 한잔하실래요?', basePay: 3500, tipMax: 1500, limitS: 135, hours: [17, 9] },
  { id: 'hospital_nurse', from: 'anam_hospital', to: 'anam_station', passenger: '근무 마친 간호사', line: '교대 근무가 이제 끝났어요. 흔들리지 않게만 가 주세요.', thanks: '오는 길에 잠깐 졸았어요. 편했다는 뜻이에요.', basePay: 2000, tipMax: 800, limitS: 50, hours: [21, 11] },
  { id: 'hospital_graduate', from: 'anam_hospital', to: 'main_gate', passenger: '오늘 퇴원한 재학생', line: '퇴원하면 정문부터 보고 싶었어요. 부드럽게 부탁드려요.', thanks: '정문이 이렇게 반가울 줄 몰랐어요.', basePay: 3500, tipMax: 1500, limitS: 105, hours: [9, 18] },
  { id: 'hospital_parent', from: 'anam_hospital', to: 'chamsari', passenger: '면회 온 부모님', line: '아이 먹일 저녁을 포장하려고요. 참살이길 초입이면 돼요.', thanks: '따뜻할 때 가져가겠네요. 고마워요.', basePay: 2500, tipMax: 1000, limitS: 60, hours: [15, 22] },
];

export const stopOf = (id: StopId): TaxiStop => TAXI_STOPS.find((q) => q.id === id)!;

/** True while this passenger waits, with the clock in minutes since midnight. */
export function waitsAt({ hours: [from, to] }: Pick<TaxiRide, 'hours'>, clockMinutes: number): boolean {
  const hour = Number.isFinite(clockMinutes) ? (((clockMinutes / 60) % 24) + 24) % 24 : 12;
  return from <= to ? hour >= from && hour < to : hour >= from || hour < to;
}

/**
 * The passenger at a stand. The same state always gives the same one: never the last one again, before all others those who fit the time of day,
 * and among these the one who rode the longest time ago.
 * history: ids of finished rides, the latest last. done: finished rides of the save, so that a new visit goes on with somebody else.
 */
export function nextRide(from: StandId, clockMinutes: number, history: readonly string[], done: number): TaxiRide {
  const last = history[history.length - 1], pool = TAXI_RIDES.filter((q) => q.from === from && q.id !== last), timely = pool.filter((q) => waitsAt(q, clockMinutes));
  const list = timely.length > 0 ? timely : pool, first = countOf(done) % list.length;
  let best = list[first]!;
  for (let i = 1; i < list.length; i++) {
    const q = list[(first + i) % list.length]!;
    if (history.lastIndexOf(q.id) < history.lastIndexOf(best.id)) best = q;
  }
  return best;
}

// ---- pay

const MAX_COUNT = 999_999_999;
/** A counter of the save. Anything that is no count is none. */
export const countOf = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.min(MAX_COUNT, Math.floor(value)) : 0);
const share = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Won for the time that is left, in steps of 100. */
export const timeTip = (ride: Pick<TaxiRide, 'tipMax' | 'limitS'>, leftS: number): number => Math.round((ride.tipMax * share(leftS / ride.limitS)) / 100) * 100;

export const SMOOTH_WON = 1500;
/** A ride without a single knock brings all of it. After one it is at most 1,000 won, and below half the comfort nothing. */
export const comfortTip = (comfort: number): number => (comfort >= 100 ? SMOOTH_WON : comfort >= 50 ? Math.round(share(comfort / 100) * 10) * 100 : 0);

/** streak: rides in a row, this one included. */
export const comboBonus = (streak: number): number => (streak >= 3 ? 2000 : streak === 2 ? 1000 : 0);

// ---- what the passenger feels

/** One accident arrives as several events. Within this time only the worst of them counts, seconds. */
export const KNOCK_S = 0.8;
/** Slower knocks than this are ordinary driving, m/s. */
export const SOFT_JOLT = 2.5;
/** Landings below this speed are bumps in the road, m/s. */
export const SOFT_LANDING = 5.5;
/** No single accident ends a ride that was smooth so far. */
export const MAX_LOSS = 45;

const loss = (v: number): number => Math.min(MAX_LOSS, Math.max(0, v));
/** Percent lost in a crash. jolt: change of speed, m/s. */
export const crashLoss = (jolt: number): number => (jolt >= SOFT_JOLT ? loss(8 + (jolt - SOFT_JOLT) * 5) : 0);
/** Percent lost in a hard landing. */
export const landingLoss = (speed: number): number => (speed > SOFT_LANDING ? loss(6 + (speed - SOFT_LANDING) * 5) : 0);

export const won = (n: number): string => '₩' + Math.round(n).toLocaleString('ko-KR');
