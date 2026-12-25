/** What the hosts say, which line fits the moment, and how often they speak. */

import { safeClamp, safeFinite } from '../campus_ambience/safe_audio.ts';
import type { ChannelId } from './channels.ts';
import { hourName, type DayPart, type Sky, type ZoneId } from './context.ts';

export type LineKind = 'dj' | 'flash';

export interface DjLine {
  readonly id: string;
  readonly text: string;
  /** 'flash' is a short piece of Anam news. */
  readonly kind: LineKind;
  /** A missing condition means the line fits always. */
  readonly channel?: ChannelId;
  readonly parts?: readonly DayPart[];
  readonly sky?: readonly Sky[];
  readonly zone?: ZoneId;
}

type When = Omit<DjLine, 'id' | 'text' | 'kind'>;
const dj = (id: string, text: string, when: When = {}): DjLine => ({ id, text, kind: 'dj', ...when });
const flash = (id: string, text: string, when: When = {}): DjLine => ({ id, text, kind: 'flash', ...when });

/** Written for this game. A line is read within the 4.5 seconds of the card, so it stays below 48 letters. */
export const DJ_LINES: readonly DjLine[] = [
  // 시간대
  dj('morning_rush', '아침 수업 지각 위기인 분들, 뛰더라도 횡단보도에서는 멈추세요.', { parts: ['morning'] }),
  dj('morning_attend', '출석 부르기 전까지는 지각이 아니라고 믿는 분들께 띄웁니다.', { parts: ['morning'] }),
  dj('morning_coffee', '빈속에 커피만 마신 분, 삼각김밥 하나라도 챙기세요.', { parts: ['morning'] }),
  dj('lunch_menu', '점심 메뉴를 못 정했다면 참살이길 첫 번째 빈자리로 가 보세요.', { parts: ['lunch'] }),
  dj('lunch_line', '학식 줄이 길어 보여도 생각보다 빨리 줄어듭니다. 아마도요.', { parts: ['lunch'] }),
  dj('lunch_alone', '혼자 먹는 점심에는 이 방송이 옆자리에 앉겠습니다.', { parts: ['lunch'] }),
  dj('afternoon_gap', '공강 두 시간, 낮잠과 과제 사이에서 고민 중이신가요?', { parts: ['afternoon'] }),
  dj('afternoon_sleepy', '3교시 뒤의 졸음은 의지로 이길 수 없습니다. 잠깐 걸어 볼까요.', { parts: ['afternoon'] }),
  dj('afternoon_team', '팀플 단톡방이 조용하다면 오늘 발표자는 당신일지도 모릅니다.', { parts: ['afternoon'] }),
  dj('evening_home', '저녁 바람이 좋습니다. 막차 시간만 잊지 말고 천천히 가세요.', { parts: ['evening'], sky: ['clear', 'cloudy'] }),
  dj('evening_dinner', '해가 졌습니다. 오늘 하루도 수강 정정 없이 버티셨네요.', { parts: ['evening'] }),
  dj('night_library', '중도에서 밤을 새우는 분들, 물 한 잔 마시고 허리 한번 펴세요.', { parts: ['night'] }),
  dj('night_report', '과제 제출 버튼은 누르셨나요? 저장만 하고 자면 안 됩니다.', { parts: ['night'] }),
  dj('night_walk', '늦은 밤 귀갓길은 밝은 큰길로, 음악은 조금 작게 들으세요.', { parts: ['night'] }),

  // 날씨
  flash('rain_umbrella', '안암동에 비가 내립니다. 우산은 건물 입구 우산꽂이를 확인하세요.', { sky: ['rain'] }),
  flash('rain_puddle', '웅덩이가 생겼습니다. 운전자는 보행자 옆에서 속도를 줄여 주세요.', { sky: ['rain'] }),
  dj('rain_shoes', '비 오는 날 흰 운동화를 신은 분께 이 곡을 바칩니다.', { sky: ['rain'] }),
  dj('rain_brake', '젖은 내리막에서는 브레이크를 평소보다 일찍 밟으세요.', { sky: ['rain'] }),
  dj('clear_walk', '하늘이 맑습니다. 한 정거장쯤 걸어도 손해가 없는 날이에요.', { sky: ['clear'], parts: ['morning', 'lunch', 'afternoon'] }),
  dj('cloudy_soft', '구름이 낮게 깔렸습니다. 사진은 이런 빛에서 잘 나옵니다.', { sky: ['cloudy'], parts: ['morning', 'lunch', 'afternoon'] }),

  // 구역
  dj('gate_meet', '정문에서 만나자고 했다면 정확히 어느 쪽인지도 정해 두세요.', { zone: 'main_gate' }),
  flash('gate_traffic', '정문 앞에 보행자가 많습니다. 차량은 서행해 주세요.', { zone: 'main_gate' }),
  dj('plaza_grass', '중앙광장을 지나는 분들, 지하 열람실에도 바깥공기를 전해 주세요.', { zone: 'central_plaza' }),
  flash('plaza_seat', '중앙광장 벤치는 지금도 먼저 앉는 사람이 임자입니다.', { zone: 'central_plaza', sky: ['clear', 'cloudy'] }),
  dj('hall_photo', '본관 앞에서 사진을 찍는다면 가운데 탑까지 한 컷에 담아 보세요.', { zone: 'main_hall' }),
  dj('hall_quiet', '본관 언덕을 오르는 중이라면 이 곡이 끝날 때쯤 도착합니다.', { zone: 'main_hall' }),
  flash('chamsari_crowd', '참살이길 골목이 붐빕니다. 배달 스쿠터와 사람을 함께 살피세요.', { zone: 'chamsari' }),
  dj('chamsari_menu', '참살이길에서 세 바퀴째 도는 분, 처음 본 그 집이 정답입니다.', { zone: 'chamsari', parts: ['lunch', 'evening'] }),
  flash('ogeori_signal', '안암오거리입니다. 신호가 많으니 차선은 미리 정해 두세요.', { zone: 'anam_ogeori' }),
  dj('ogeori_pajeon', '안암오거리에 전 부치는 냄새가 난다면 오늘 공부는 끝난 겁니다.', { zone: 'anam_ogeori', parts: ['evening', 'night'] }),
  dj('beophu_alley', '법후 골목은 좁습니다. 창문을 내리고 천천히 지나가세요.', { zone: 'beophu' }),
  dj('beophu_rice', '법후에서 밥집을 고르는 중이라면 줄 선 쪽에 한 표 던집니다.', { zone: 'beophu', parts: ['lunch', 'evening'] }),
  flash('hospital_quiet', '안암병원 앞입니다. 경적은 줄이고 구급차에는 길을 내주세요.', { zone: 'hospital' }),
  dj('hospital_cheer', '병원 앞을 지나는 모든 분께 조용히 응원을 보냅니다.', { zone: 'hospital' }),
  dj('science_night', '이공계 실험실 불이 아직 켜져 있네요. 데이터는 안녕하신가요?', { zone: 'science', parts: ['evening', 'night'] }),
  flash('science_shuttle', '이공계 캠퍼스에서 정문까지, 셔틀을 놓쳤다면 뛰어야 합니다.', { zone: 'science' }),

  // 채널
  dj('kubs_story', 'KUBS로 사연을 보내 주세요. 학점 민원은 받지 않습니다.', { channel: 1 }),
  dj('kubs_lost', '학생증을 잃어버린 분, 가방 앞주머니를 한 번만 더 보세요.', { channel: 1 }),
  dj('lofi_focus', '다음 곡은 건반 하나와 빗자루 드럼뿐입니다. 집중하기 좋아요.', { channel: 2 }),
  dj('lofi_late', '재즈는 틀린 음도 다음 음으로 풀어냅니다. 과제도 그렇습니다.', { channel: 2, parts: ['evening', 'night'] }),
  dj('cheer_clap', '운전 중에는 손뼉 대신 마음으로만 박자를 맞춰 주세요.', { channel: 3 }),
  dj('cheer_drum', '북소리에 맞춰 어깨를 펴세요. 오늘은 우리가 이기는 날입니다.', { channel: 3 }),
];

export interface Moment {
  readonly channel: ChannelId;
  readonly part: DayPart;
  readonly sky: Sky;
  readonly zone: ZoneId | null;
}

export function fits(line: DjLine, m: Moment): boolean {
  return (line.channel === undefined || line.channel === m.channel)
    && (line.parts === undefined || line.parts.includes(m.part))
    && (line.sky === undefined || line.sky.includes(m.sky))
    && (line.zone === undefined || line.zone === m.zone);
}

/** Lines about this very place count most, then the rain, then the hour. */
const weightOf = (line: DjLine): number =>
  1 + (line.zone ? 9 : 0) + (line.sky?.length === 1 && line.sky[0] === 'rain' ? 5 : 0) + (line.parts ? 2 : 0) + (line.channel ? 1 : 0);

/** Lines that are not repeated until this many others have been heard. */
export const MEMORY = 10;

export class LinePicker {
  readonly #rng: () => number;
  readonly #lines: readonly DjLine[];
  #recent: string[] = [];

  constructor(rng: () => number, lines: readonly DjLine[] = DJ_LINES) {
    this.#rng = rng;
    this.#lines = lines;
  }

  /**
   * Chooses without remembering; call remember() once the line was really heard.
   * wanted narrows the choice, for example to rain when it has just started; it is ignored when nothing is left.
   */
  pick(m: Moment, wanted?: (line: DjLine) => boolean): DjLine | null {
    const fitting = this.#lines.filter((l) => fits(l, m));
    if (fitting.length === 0) return null;
    let pool = fitting.filter((l) => !this.#recent.includes(l.id));
    // Everything was heard lately: the line that was heard longest ago comes back.
    if (pool.length === 0) {
      const oldest = this.#recent.find((id) => fitting.some((l) => l.id === id));
      pool = fitting.filter((l) => l.id === oldest);
    }
    const narrowed = wanted ? pool.filter(wanted) : [];
    if (narrowed.length > 0) pool = narrowed;

    let left = safeClamp(this.#rng(), 0, 0.999999, 0) * pool.reduce((sum, l) => sum + weightOf(l), 0);
    return pool.find((l) => (left -= weightOf(l)) < 0) ?? pool[pool.length - 1]!;
  }

  remember(line: DjLine): void {
    this.#recent = [...this.#recent.filter((id) => id !== line.id), line.id].slice(-MEMORY);
  }

  reset(): void { this.#recent = []; }
}

export const COOLDOWN_MIN_S = 35;
export const COOLDOWN_MAX_S = 55;
/** The music has the word first after a station was tuned in. */
export const FIRST_TALK_S = 6;

/** Keeps 35 to 55 seconds between two talks, on whatever station they are. */
export class TalkTimer {
  readonly #rng: () => number;
  #sinceTalk = Infinity;
  #cooldown = COOLDOWN_MIN_S;
  #settle = FIRST_TALK_S;

  constructor(rng: () => number) { this.#rng = rng; }

  get ready(): boolean { return this.#settle <= 0 && this.#sinceTalk >= this.#cooldown; }
  /** The longest pause is over, so nothing may hold the host back any longer. */
  get overdue(): boolean { return this.#settle <= 0 && this.#sinceTalk >= COOLDOWN_MAX_S; }
  get sinceTalkS(): number { return this.#sinceTalk; }
  get cooldownS(): number { return this.#cooldown; }

  update(dt: number): void {
    const step = safeClamp(dt, 0, 1, 0);
    this.#sinceTalk += step;
    this.#settle = Math.max(0, this.#settle - step);
  }
  tuned(): void { this.#settle = FIRST_TALK_S; }
  spoke(): void {
    this.#sinceTalk = 0;
    this.#cooldown = COOLDOWN_MIN_S + safeClamp(this.#rng(), 0, 1, 0) * (COOLDOWN_MAX_S - COOLDOWN_MIN_S);
  }
  reset(): void {
    this.#sinceTalk = Infinity;
    this.#cooldown = COOLDOWN_MIN_S;
    this.#settle = FIRST_TALK_S;
  }
}

/** Spoken on KUBS just after the full hour. */
export function hourLine(hour: number): string {
  const h = ((Math.floor(safeFinite(hour, 12)) % 24) + 24) % 24;
  const tail = h === 9 ? '1교시 강의실 문이 닫히기 직전입니다.'
    : h === 12 ? '오전 수업 고생하셨습니다.'
      : h === 18 ? '저녁은 든든하게 드세요.'
        : h === 0 ? '오늘 할 일은 이제 어제 일이 됐네요.'
          : h >= 22 || h < 6 ? '아직 깨어 있는 분들과 함께합니다.'
            : '다음 강의실은 확인하셨나요?';
  return `KUBS가 ${hourName(h)}${h === 0 ? '을' : '를'} 알려 드립니다. ${tail}`;
}
