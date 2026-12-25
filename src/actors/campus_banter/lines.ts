import { chimes, LINES_V2 } from './lines_v2.ts';
import type { BanterLine, BanterMoment, BanterZone } from './types.ts';

export const RAIN_FROM = 0.25;
export const NIGHT_FROM = 0.55;
/** Characters, spaces included. */
export const MAX_LINE_LENGTH = 18;

/** Minutes since midnight. */
const h = (hour: number, minute = 0): number => hour * 60 + minute;
const PLAZA: readonly BanterZone[] = ['main_gate', 'central_plaza', 'main_hall'];
const CAMPUS: readonly BanterZone[] = [...PLAZA, 'minju', 'campus'];
const STREET: readonly BanterZone[] = ['chamsari', 'ogeori', 'godaeap', 'beophu'];

/** The first ninety lines. They stay as they are. */
export const LINES_V1: readonly BanterLine[] = [
  // 중앙광장 · 본관 · 정문
  { id: 'jungdo_full', text: '중도 자리 벌써 다 찼어', at: PLAZA, who: 'student', hours: [h(9), h(22)] },
  { id: 'beojji_lying', text: '버찌 또 중앙광장 누워 있네', at: PLAZA, sky: 'dry', light: 'day', needs: 'cat_at_home' },
  { id: 'hosang_photo', text: '호상 앞에서 사진 찍고 가자', at: PLAZA, sky: 'dry', light: 'day' },
  { id: 'due_2359', text: '과제 마감 11시 59분인데', at: CAMPUS, who: 'student', hours: [h(15), h(23, 59)] },
  { id: 'donkatsu', text: '오늘 학식 돈까스 나왔대', at: CAMPUS, who: 'student', hours: [h(11), h(14)] },
  { id: 'main_hall_light', text: '이 시간 본관 햇살 좋다', at: ['main_hall', 'central_plaza'], sky: 'dry', light: 'day' },
  { id: 'grass_nap', text: '잔디밭에서 딱 10분만 눕자', at: PLAZA, sky: 'dry', light: 'day' },
  { id: 'gate_meet', text: '정문 앞에서 만나기로 했어', at: ['main_gate', 'central_plaza'] },
  { id: 'first_class', text: '1교시는 진짜 아닌 것 같아', at: CAMPUS, who: 'student', hours: [h(8), h(11)] },
  { id: 'parents_visit', text: '부모님 오시면 여기부터 가자', at: PLAZA, who: 'student', light: 'day' },
  { id: 'team_ghost', text: '팀플 조원이 답장을 안 해', at: CAMPUS, who: 'student' },
  { id: 'gate_tourist', text: '정문이 사진보다 훨씬 크네', at: ['main_gate'], light: 'day' },
  { id: 'jungdo_seat', text: '중도 말고 백기로 갈까?', at: PLAZA, who: 'student', hours: [h(9), h(22)] },
  // 캠퍼스 어디서나
  { id: 'squirrel', text: '다람쥐길에서 다람쥐 봤어', at: CAMPUS, sky: 'dry', light: 'day' },
  { id: 'exam_range', text: '중간고사 범위 어디까지지?', at: CAMPUS, who: 'student' },
  { id: 'no_class', text: '오늘 2교시 휴강이래!', at: CAMPUS, who: 'student', hours: [h(8), h(11)] },
  { id: 'hill', text: '등굣길 언덕은 늘 힘들다', at: CAMPUS, who: 'student', hours: [h(8), h(13)] },
  { id: 'midterm', text: '벌써 시험 기간이라니', at: CAMPUS, who: 'student' },
  { id: 'jacket', text: '과잠 입으니까 딱 좋다', at: CAMPUS, who: 'student', sky: 'dry' },
  { id: 'attendance', text: '출석 부르기 전에 뛰자', at: CAMPUS, who: 'student', hours: [h(8, 30), h(16)] },
  { id: 'ppt', text: '발표 자료 누가 합치기로 했지?', at: CAMPUS, who: 'student' },
  // 민주광장
  { id: 'ipselenti', text: '입실렌티 응원 연습 몇 시지?', at: ['minju'], who: 'student', hours: [h(10), h(19)] },
  { id: 'daejabo', text: '민광 대자보 새로 붙었네', at: ['minju'], light: 'day' },
  { id: 'cheer_moves', text: '응원 동작 또 까먹었어', at: ['minju'], who: 'student' },
  { id: 'club_booth', text: '동아리 부스 구경하고 가자', at: ['minju'], who: 'student', sky: 'dry', hours: [h(10), h(18)] },
  { id: 'minju_meet', text: '민광 계단에서 기다릴게', at: ['minju'], sky: 'dry' },
  { id: 'throat', text: '응원하다 목 다 쉬었어', at: ['minju'], who: 'student' },
  { id: 'nocheon', text: '노천에서 공연 한대', at: ['minju'], sky: 'dry', hours: [h(12), h(19)] },
  { id: 'hakgwan_coffee', text: '학관에서 커피 한잔하자', at: ['minju'], hours: [h(9), h(19)] },
  // 참살이길 · 안암오거리 · 고대앞 · 법후
  { id: 'gukbap', text: '참살이 국밥 한 그릇 가자', at: ['chamsari', 'ogeori', 'godaeap'] },
  { id: 'free_period', text: '공강인데 카페 갈 사람?', at: STREET, who: 'student', hours: [h(10), h(18)] },
  { id: 'beophu_gem', text: '법후 숨은 맛집 찾았다', at: ['beophu'] },
  { id: 'lunch_line', text: '여기 점심 줄 벌써 길다', at: STREET, hours: [h(11, 20), h(13, 30)] },
  { id: 'menu_vote', text: '제육이냐 돈까스냐 골라 봐', at: STREET, hours: [h(11), h(20)] },
  { id: 'coupon', text: '쿠폰 하나만 더 찍으면 돼', at: STREET, hours: [h(9), h(21)] },
  { id: 'iced', text: '추워도 아이스 아메리카노지', at: STREET, hours: [h(8), h(20)] },
  { id: 'no_queue', text: '웬일로 줄이 없네?', at: STREET, hours: [h(11), h(20)] },
  { id: 'copy_shop', text: '제본 맡긴 거 찾아야 돼', at: STREET, who: 'student', hours: [h(9), h(19)] },
  { id: 'ogeori_light', text: '오거리 신호 진짜 길다', at: ['ogeori'] },
  { id: 'bus_stops', text: '버스 두 정거장 남았대', at: ['godaeap', 'ogeori'] },
  { id: 'rent', text: '법후 자취방 구하기 힘들다', at: ['beophu'], who: 'student' },
  { id: 'bungeo', text: '붕어빵 천 원에 몇 개예요?', at: ['godaeap', 'chamsari'], hours: [h(14), h(22)] },
  { id: 'alley_quiet', text: '법후 골목은 조용해서 좋아', at: ['beophu'] },
  { id: 'dinner_where', text: '저녁은 참살이에서 먹자', at: ['chamsari', 'ogeori', 'godaeap'], hours: [h(17), h(20)] },
  { id: 'split_bill', text: '내가 살게, 다음엔 네가 사', at: STREET },
  // 안암병원
  { id: 'shift', text: '교대 시간 맞춰 가야 해', at: ['hospital'] },
  { id: 'outpatient', text: '외래 진료 대기 금방이네', at: ['hospital'], hours: [h(8, 30), h(17)] },
  { id: 'visit', text: '면회 시간 아직 괜찮지?', at: ['hospital'], hours: [h(10), h(20)] },
  { id: 'checkup', text: '검사 결과 괜찮대, 다행이다', at: ['hospital'], hours: [h(9), h(18)] },
  { id: 'pharmacy', text: '약국 들렀다가 집에 가자', at: ['hospital'], hours: [h(9), h(19)] },
  { id: 'fruit', text: '병문안엔 역시 과일이지', at: ['hospital'], hours: [h(10), h(20)] },
  { id: 'get_well', text: '얼른 나아서 같이 산책하자', at: ['hospital'] },
  { id: 'hospital_shuttle', text: '셔틀 타면 금방 내려가', at: ['hospital'], hours: [h(8), h(19)] },
  // 이공계 · 하나스퀘어
  { id: 'hana_seat', text: '하나스퀘어 자리 있나?', at: ['science'], who: 'student' },
  { id: 'lab_report', text: '실험 레포트 오늘까지야', at: ['science'], who: 'student' },
  { id: 'compile', text: '코드가 왜 되는지 모르겠어', at: ['science'], who: 'student' },
  { id: 'aegineung', text: '애기능 한 바퀴 돌고 오자', at: ['science'], sky: 'dry' },
  { id: 'lab_coat', text: '실험복 또 두고 왔다', at: ['science'], who: 'student' },
  { id: 'go_down', text: '본캠까지 걸어가면 멀지?', at: ['science'] },
  { id: 'server', text: '학과 서버 또 죽었대', at: ['science'], who: 'student' },
  { id: 'calculator', text: '공학용 계산기 빌려줄 사람', at: ['science'], who: 'student', hours: [h(8), h(20)] },
  { id: 'kwado', text: '과도 말고 하스로 와', at: ['science'], who: 'student' },
  // 비
  { id: 'no_umbrella', text: '우산 안 챙겼는데...', sky: 'rain', needs: 'no_umbrella' },
  { id: 'puddle', text: '참살이길 물웅덩이 조심해', at: STREET, sky: 'rain' },
  { id: 'share_umbrella', text: '학관까지만 같이 쓰고 가자', at: CAMPUS, sky: 'rain' },
  { id: 'rain_pajeon', text: '비 오는데 파전 어때?', at: STREET, sky: 'rain' },
  { id: 'wet_shoes', text: '양말까지 다 젖었어', sky: 'rain' },
  { id: 'rain_stop', text: '이 비 언제 그친대?', sky: 'rain' },
  { id: 'rain_run', text: '건물까지 뛰자, 하나 둘!', at: [...CAMPUS, 'science'], sky: 'rain', needs: 'no_umbrella' },
  { id: 'rain_smell', text: '비 냄새 좋다, 그치?', sky: 'rain' },
  { id: 'slippery', text: '미끄러워, 천천히 걸어', sky: 'rain' },
  // 밤
  { id: 'all_nighter', text: '야작 끝내고 막차 타야 해', at: [...CAMPUS, 'science', 'ogeori'], who: 'student', light: 'night', hours: [h(21), h(0, 30)] },
  { id: 'fairy_lights', text: '밤 참살이길 알전구 예쁘다', at: STREET, light: 'night' },
  { id: 'night_hall', text: '불 켜진 본관은 또 다르네', at: PLAZA, light: 'night' },
  { id: 'night_snack', text: '야식 뭐 시킬지 정했어?', light: 'night', hours: [h(20), h(2)] },
  { id: 'night_library', text: '중도 불은 꺼질 줄을 몰라', at: PLAZA, light: 'night' },
  { id: 'second_round', text: '2차는 어디로 갈까?', at: STREET, light: 'night', hours: [h(20), h(1)] },
  { id: 'moon', text: '오늘 달 진짜 밝다', sky: 'dry', light: 'night' },
  { id: 'night_home', text: '집 도착하면 꼭 연락해', light: 'night' },
  { id: 'night_lab', text: '연구실 불 아직 켜져 있네', at: ['science'], light: 'night' },
  { id: 'night_ward', text: '병원은 밤에도 환하네', at: ['hospital'], light: 'night' },
  // 안암 어디서나
  { id: 'weekend', text: '이번 주말에 뭐 해?' },
  { id: 'battery', text: '배터리 3퍼센트 남았어' },
  { id: 'weather_good', text: '오늘 걷기 딱 좋은 날이다', sky: 'dry', light: 'day' },
  { id: 'walk_more', text: '한 정거장만 걸어가자', sky: 'dry' },
  { id: 'hungry', text: '배고픈데 뭐 좀 먹을까?', hours: [h(10), h(22)] },
  { id: 'photo_shake', text: '아까 사진 흔들렸더라' },
  { id: 'almost_there', text: '거의 다 왔어, 5분만!' },
  { id: 'earphone', text: '이어폰 한쪽 어디 갔지?' },
  { id: 'weather_cold', text: '아침저녁으로 쌀쌀하네', hours: [h(17), h(10)] },
];
export const LINES: readonly BanterLine[] = [...LINES_V1, ...LINES_V2];

const DAY = 1440;
const within = (minutes: number, [from, to]: readonly [number, number]): boolean => {
  const m = ((minutes % DAY) + DAY) % DAY;
  return from <= to ? m >= from && m < to : m >= from || m < to;
};

/** Whether somebody could say the line here and now. */
export function fits(line: BanterLine, now: BanterMoment): boolean {
  if (line.at && !line.at.includes(now.zone)) return false;
  if (line.sky && (line.sky === 'rain') !== now.rain >= RAIN_FROM) return false;
  if (line.sky === 'clear' && !now.clear) return false;
  if (line.light && (line.light === 'night') !== now.night >= NIGHT_FROM) return false;
  if (line.hours && !within(now.clockMinutes, line.hours)) return false;
  if (line.who === 'student' && !now.student) return false;
  if (line.needs === 'no_umbrella' && now.umbrella) return false;
  if (line.near) {
    const site = now.near?.[line.near.mark] ?? null;
    if (site === null || (line.near.sites && !line.near.sites.includes(site))) return false;
  }
  if (line.chime && !chimes(line.chime, now.clockMinutes)) return false;
  if (line.deed && !now.deeds?.has(line.deed)) return false;
  if (line.spot) {
    const site = now.spots?.[line.spot.mark] ?? null;
    if (site === null || (line.spot.sites && !line.spot.sites.includes(site))) return false;
  }
  if (line.stage && line.stage !== now.stage) return false;
  if (line.spotV4) {
    const site = now.spotsV4?.[line.spotV4.mark] ?? null;
    if (site === null || (line.spotV4.sites && !line.spotV4.sites.includes(site))) return false;
  }
  if (line.fame && !now.fames?.has(line.fame)) return false;
  return line.needs !== 'cat_at_home' || now.catAtHome;
}

/** Share of lines about the rain while it rains, about the night after dark, and about the place at other times. */
const RAIN_SHARE = 0.5;
const NIGHT_SHARE = 0.4;
const PLACE_SHARE = 0.85;
/** Share of lines about a sight close by, asked before all of these. */
const NEAR_SHARE = 0.6;
/** Share of lines about a player whom people know. At other times they say none of them. */
const KNOWN_SHARE = 0.1;
const isAboutPlayer = (l: BanterLine): boolean => l.deed !== undefined || l.fame !== undefined;
const isBesidePlace = (l: BanterLine): boolean => l.near !== undefined || l.spot !== undefined || l.spotV4 !== undefined;
/** The last lines are not repeated while others fit. */
const REMEMBER = 24;

export class LinePicker {
  private readonly rng: () => number;
  private readonly lines: readonly BanterLine[];
  private readonly recent: string[] = [];

  constructor(rng: () => number, lines: readonly BanterLine[] = LINES) {
    this.rng = rng;
    this.lines = lines;
  }

  pick(now: BanterMoment): BanterLine | null {
    const fitting = this.lines.filter((l) => fits(l, now));
    if (fitting.length === 0) return null;
    let pool = fitting.filter((l) => !this.recent.includes(l.id));
    if (pool.length === 0) {
      // Everything was said lately, so the oldest one comes round again.
      return fitting.reduce((a, b) => (this.recent.indexOf(b.id) < this.recent.indexOf(a.id) ? b : a));
    }
    const prefer = (share: number, wanted: (l: BanterLine) => boolean): boolean => {
      const some = pool.filter(wanted);
      if (some.length === 0 || this.rng() >= share) return false;
      pool = some;
      return true;
    };
    if (prefer(KNOWN_SHARE, isAboutPlayer)) return this.any(pool);
    const others = pool.filter((l) => !isAboutPlayer(l));
    if (others.length > 0) pool = others;
    if (!prefer(NEAR_SHARE, isBesidePlace) && !prefer(RAIN_SHARE, (l) => l.sky === 'rain') && !prefer(NIGHT_SHARE, (l) => l.light === 'night')) {
      prefer(PLACE_SHARE, (l) => l.at !== undefined);
    }
    return this.any(pool);
  }

  private any(pool: readonly BanterLine[]): BanterLine {
    return pool[Math.min(pool.length - 1, Math.floor(this.rng() * pool.length))]!;
  }

  /** Call it once the line is really on the screen. */
  remember(line: BanterLine): void {
    const known = this.recent.indexOf(line.id);
    if (known >= 0) this.recent.splice(known, 1);
    this.recent.push(line.id);
    if (this.recent.length > REMEMBER) this.recent.shift();
  }

  reset(): void {
    this.recent.length = 0;
  }
}
