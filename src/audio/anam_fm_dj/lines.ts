/** What the hosts say, which line fits the moment, and how often they speak. */

import { safeClamp, safeFinite } from '../campus_ambience/safe_audio.ts';
import type { ChannelId } from './channels.ts';
import { hourName, type DayPart, type Sky, type ZoneId } from './context.ts';
import type { FeatId } from './feats.ts';
import type { SpotId } from './spots.ts';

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
  /** A smaller place than a zone. */
  readonly spot?: SpotId;
  /** Minutes since midnight, from up to but not including to, for what a part of the day is too long for. */
  readonly hours?: readonly [from: number, to: number];
  /** Answers to something the player has done. */
  readonly feat?: FeatId;
}

type When = Omit<DjLine, 'id' | 'text' | 'kind'>;
const dj = (id: string, text: string, when: When = {}): DjLine => ({ id, text, kind: 'dj', ...when });
const flash = (id: string, text: string, when: When = {}): DjLine => ({ id, text, kind: 'flash', ...when });

const DRY: readonly Sky[] = ['clear', 'cloudy'];
const LATE: readonly DayPart[] = ['evening', 'night'];
const h = (hour: number, minute = 0): number => hour * 60 + minute;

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

  // 89.1 KUBS: 정문, 중앙광장, 본관
  dj('gate_shuttle', '정문에 순환 셔틀이 섭니다. 이공계까지 걸어갈 각오는 넣어 두세요.', { channel: 1, zone: 'main_gate' }),
  dj('gate_toast', '정문 앞 고대토스트를 드셨다면, 1교시 전에 입가를 한번 확인하세요.', { zone: 'main_gate', parts: ['morning'] }),
  dj('gate_clock', '정문 시계탑은 매시 정각에 울립니다. 지각인지 아닌지 바로 알 수 있죠.', { channel: 1, zone: 'main_gate' }),
  dj('gate_view', '정문 옆 전망대에 서면 잔디 너머 본관까지 한눈에 들어옵니다.', { channel: 1, zone: 'main_gate', sky: DRY }),
  dj('gate_quiz', '바닥에 물음표가 보이면 고대 상식 퀴즈입니다. 세 문제면 끝나요.', { channel: 1, zone: 'main_gate' }),
  flash('plaza_board', '중앙광장 지하 게시판에 열람실 매너 안내가 붙었습니다. 뜨끔하네요.', { channel: 1, zone: 'central_plaza' }),
  dj('plaza_clock', '중앙광장 시계탑 앞 약속은 정각이 좋습니다. 종소리가 대신 재촉해요.', { channel: 1, zone: 'central_plaza' }),
  dj('hall_shuttle', '본관 앞길에도 순환 셔틀이 섭니다. 언덕은 내려갈 때만 걸어 볼까요.', { channel: 1, zone: 'main_hall' }),
  dj('hall_quiz', '본관 앞 상식 퀴즈에 도전하려면 본관이 사적 몇 호인지 알고 가세요.', { channel: 1, zone: 'main_hall' }),
  flash('hall_board', '본관 산책로 게시판 소식입니다. 다람쥐에게 과자를 주지 말아 달랍니다.', { channel: 1, zone: 'main_hall' }),
  flash('minju_board', '민주광장 게시판에 새 대자보가 붙었습니다. 4.18 구국대장정 소식이에요.', { channel: 1, spot: 'minju_plaza' }),
  dj('inchon_view', '인촌기념관 언덕 전망대는 분수 소리까지 들리는 자리입니다.', { channel: 1, spot: 'inchon_hill' }),
  dj('quiz_call', '고대 상식 퀴즈는 모두 스무 문제입니다. 선배 찬스는 없습니다.', { channel: 1 }),
  dj('view_count', '캠퍼스 전망대는 다섯 곳입니다. 공강 한 번에 한 곳이면 넉넉해요.', { channel: 1, sky: DRY }),

  // 89.1 KUBS: 안암역, 참살이길, 안암오거리, 법후
  flash('station_bus', '안암역 승차대에는 273번과 고대 셔틀이 섭니다. 144번은 오거리예요.', { channel: 1, spot: 'anam_station' }),
  flash('station_tent', '안암역 앞 주황 포차에 불이 켜졌습니다. 막차 놓친 분은 어묵부터 드세요.', { channel: 1, spot: 'anam_station', parts: LATE }),
  dj('chamsari_hotteok', '참살이길 리어카에서 붕어빵과 호떡이 익고 있습니다. 두 손을 비워 두세요.', { channel: 1, zone: 'chamsari', parts: LATE }),
  flash('chamsari_board', '참살이길 게시판에 야식 동아리 모집이 떴습니다. 이름이 한입만이네요.', { channel: 1, zone: 'chamsari' }),
  dj('chamsari_alley', '참살이길 골목은 입간판만 읽고 걸어도 저녁 메뉴가 정해집니다.', { zone: 'chamsari', parts: ['afternoon', 'evening'] }),
  flash('ogeori_bus', '안암오거리 승차대는 144번입니다. 273번과 셔틀은 안암역에서 타세요.', { channel: 1, zone: 'anam_ogeori' }),
  dj('law_back_snack', '법후 초입 떡볶이는 판례보다 맵습니다. 물 한 잔 미리 챙기세요.', { channel: 1, spot: 'law_back' }),
  flash('stalls_open', '토스트, 호떡, 어묵, 떡볶이, 컵밥. 야식 포차 다섯 곳이 밤새 엽니다.', { channel: 1, parts: ['night'] }),

  // 89.1 KUBS: 하나스퀘어, 애기능, 안암병원
  dj('science_clock', '하나스퀘어 시계탑이 보이면 다음 실험까지 몇 분인지 확인하세요.', { channel: 1, zone: 'science' }),
  dj('science_view', '하나스퀘어 전망대에서는 유리 지붕에 비친 하늘까지 보입니다.', { channel: 1, zone: 'science', sky: DRY, parts: ['morning', 'lunch', 'afternoon'] }),
  dj('science_biotope', '하나스퀘어 옆 육생비오톱은 천천히 걸어야 보입니다. 보고서는 잠깐 접고요.', { channel: 1, zone: 'science', sky: DRY }),
  dj('science_cupbap', '애기능 컵밥 카트는 2분이면 한 그릇입니다. 실험보다 결과가 확실하네요.', { zone: 'science', parts: LATE }),
  flash('science_board', '애기능 게시판에 밴드부 모집이 떴습니다. 트라이앵글이 제일 치열하대요.', { channel: 1, zone: 'science' }),
  dj('black_wall_walk', '검은벽 인공폭포 앞입니다. 실험실 환풍기보다는 확실히 듣기 좋죠.', { channel: 1, spot: 'black_wall' }),
  dj('biotope_walk', 'SK미래관 옆 육생비오톱에 수련이 떠 있습니다. 눈으로만 담아 가세요.', { channel: 1, spot: 'biotope' }),
  dj('hospital_shuttle', '안암병원 앞에도 순환 셔틀이 섭니다. 진료 마치고 천천히 타고 가세요.', { channel: 1, zone: 'hospital' }),
  flash('hospital_board', '병원 정원 게시판에 자취방을 구한다는 글이 붙었습니다. 사정이 있대요.', { channel: 1, zone: 'hospital' }),

  // 89.1 KUBS: 도로
  dj('speed_safe', '스피드 단속 구간입니다. 최고 기록도 좋지만 무사고가 제일 어렵습니다.', { channel: 1, spot: 'speed_road' }),
  flash('speed_camera', '이 구간에 단속 카메라가 있습니다. 속도와 표정을 함께 관리해 주세요.', { channel: 1, spot: 'speed_road' }),
  dj('speed_rain', '젖은 단속 구간에서는 기록 도전을 쉬세요. 별은 도망가지 않습니다.', { spot: 'speed_road', sky: ['rain'] }),

  // 89.1 KUBS: 시간과 날씨
  dj('kubs_uphill', '등굣길 언덕이 유난히 길다면 셔틀 정류장부터 찾아보세요.', { channel: 1, parts: ['morning'] }),
  dj('kubs_work', '출근길에 듣고 계신 교직원 여러분, 오늘도 먼저 불을 켜 주셨네요.', { channel: 1, parts: ['morning'] }),
  dj('kubs_sunset', '곧 해가 집니다. 본관 돌벽이 붉어지는 몇 분을 놓치지 마세요.', { channel: 1, sky: ['clear'], hours: [h(17), h(17, 50)] }),
  dj('kubs_rain_stop', '비 오는 날에는 지붕 있는 스마트 승차대에서 셔틀을 기다리세요.', { channel: 1, sky: ['rain'] }),
  dj('kubs_night_clock', '밤에는 시계탑 네 곳에 불이 들어옵니다. 귀갓길 시간도 확인하고 가세요.', { channel: 1, parts: ['night'] }),

  // 93.5 로파이
  dj('lofi_library', '중도에서 과제 중인 분들, 저장 한 번 하고 다음 곡으로 넘어가겠습니다.', { channel: 2, parts: LATE }),
  dj('lofi_hana', '하나스퀘어 구석 자리에 계신 분, 커서만 깜빡이는 시간도 공부입니다.', { channel: 2, zone: 'science' }),
  dj('lofi_squirrel', '비 오는 다람쥐길에서는 걸음이 느려집니다. 이 곡도 그 속도로 갑니다.', { channel: 2, zone: 'main_hall', sky: ['rain'] }),
  dj('lofi_rain_view', '비 오는 날 전망대에 서면 캠퍼스가 조금 작고 조용해 보입니다.', { channel: 2, sky: ['rain'] }),
  dj('lofi_rain', '빗소리가 드럼을 대신하는 날입니다. 볼륨은 조금 낮춰도 괜찮아요.', { channel: 2, sky: ['rain'] }),
  dj('lofi_broth', '포차에서 어묵 국물 한 컵, 그다음에 과제 한 장. 순서는 이렇습니다.', { channel: 2, parts: LATE }),
  dj('lofi_tent', '포장마차 비닐에 김이 서렸습니다. 국물이 식기 전에 한 곡 듣고 가세요.', { channel: 2, spot: 'anam_station', parts: LATE }),
  dj('lofi_sunset', '노을이 지는 동안에는 말을 줄이겠습니다. 잠깐 창밖을 보세요.', { channel: 2, sky: ['clear'], hours: [h(17), h(18, 10)] }),
  dj('lofi_dawn', '새벽입니다. 깨어 있는 이유는 묻지 않고 다음 곡을 틀겠습니다.', { channel: 2, hours: [h(2), h(6)] }),
  dj('lofi_morning', '아침부터 로파이를 고른 분, 커피가 식기 전에 한 곡만 듣고 일어나요.', { channel: 2, parts: ['morning'] }),
  dj('lofi_alley', '알전구 켜진 참살이길 골목입니다. 집까지 한 곡 정도 남았겠네요.', { channel: 2, zone: 'chamsari', parts: LATE }),
  dj('lofi_pond', '연못가에서 듣는 분은 볼륨을 조금 낮춰 보세요. 물소리가 잘 섞입니다.', { channel: 2, spot: 'biotope' }),

  // 101.9 응원가
  dj('cheer_gate', '정문을 지나는 분들께 입장 음악을 깔아 드립니다. 어깨 펴고 들어오세요!', { channel: 3, zone: 'main_gate' }),
  dj('cheer_hall', '본관 언덕, 이 박자에 맞춰 걸으면 금방입니다. 왼발부터 갑니다!', { channel: 3, zone: 'main_hall' }),
  dj('cheer_minju', '민주광장에 계신 분, 지금 박수를 치면 그게 응원 연습입니다!', { channel: 3, spot: 'minju_plaza' }),
  dj('cheer_shuttle', '셔틀 한 번이면 자연계까지 원정 응원입니다. 목은 내려서 푸세요!', { channel: 3 }),
  dj('cheer_science', '원정 응원단, 자연계 도착했습니다! 하나스퀘어까지 북소리 들리나요?', { channel: 3, zone: 'science' }),
  dj('cheer_badge_hunt', '숨은 호랑이 배지는 열다섯 개입니다. 찾을 때마다 북 한 번 치겠습니다!', { channel: 3 }),
  dj('cheer_codex_page', '고대 생활 도감의 빈칸도 응원합니다. 다음 한 칸, 가 봅시다!', { channel: 3 }),
  dj('cheer_speed', '단속 구간 직선입니다! 박자는 마음껏 달리고, 신호 앞에서는 멈춥니다!', { channel: 3, spot: 'speed_road' }),
  dj('cheer_rain', '비가 와도 응원은 취소되지 않습니다. 대신 우산은 접지 마세요!', { channel: 3, sky: ['rain'] }),
  dj('cheer_morning', '1교시 가는 발걸음에 북소리를 붙였습니다. 오늘 출석은 이겼습니다!', { channel: 3, parts: ['morning'] }),
  dj('cheer_late', '이 시간에 응원가를 고른 분, 창문만 닫아 주시면 끝까지 달립니다!', { channel: 3, parts: LATE }),

  // 해 본 일에 답하는 사연
  dj('did_snack', '야식 포차에 다녀온 분의 사연입니다. 한 입만 먹으려고 했답니다.', { feat: 'snack' }),
  dj('did_snack_lofi', '야식 드신 분께는 조금 느린 곡을 드립니다. 소화될 때까지 천천히요.', { feat: 'snack', channel: 2 }),
  dj('did_snack_all', '야식 포차 다섯 곳을 다 드셨다는 사연입니다. 내일은 계단으로 다니세요.', { feat: 'snack_all' }),
  dj('did_shuttle', '셔틀을 타 본 분의 사연입니다. 언덕이 이렇게 짧은 줄 몰랐답니다.', { feat: 'shuttle' }),
  dj('did_shuttle_cheer', '셔틀 타신 분, 원정 응원단 명단에 올렸습니다. 다음 정류장도 갑시다!', { feat: 'shuttle', channel: 3 }),
  dj('did_quiz', '상식 퀴즈를 맞힌 분, 축하합니다. 전공 시험도 사지선다면 좋을 텐데요.', { feat: 'quiz' }),
  dj('did_quiz_all', '상식 퀴즈 스무 문제를 다 맞힌 분, 다음 문제 출제를 부탁드립니다.', { feat: 'quiz_all' }),
  dj('did_photo', '안암 12경을 찍고 있다는 사연입니다. 수평만 맞으면 벌써 작품이에요.', { feat: 'photo' }),
  dj('did_photo_all', '안암 12경을 모두 찍은 분이 나왔습니다. 이제 사진첩만 정리하면 됩니다.', { feat: 'photo_all' }),
  dj('did_speed3', '단속 구간에서 별 세 개를 받은 분, 축하합니다. 다음 신호는 지켜 주세요.', { feat: 'speed3' }),
  dj('did_speed3_cheer', '별 세 개짜리 질주가 나왔습니다! 박수는 차를 세우고 받으세요!', { feat: 'speed3', channel: 3 }),
  dj('did_speed_all', '단속 구간 여섯 곳에서 모두 별 세 개, 안암의 전설께 이 곡을 띄웁니다.', { feat: 'speed_all' }),
  dj('did_badge', '숨은 호랑이 배지를 찾은 분이 있습니다. 호랑이도 꽤 놀랐을 겁니다.', { feat: 'badge' }),
  dj('did_badge_cheer', '호랑이 배지를 찾은 분께 북 한 번 드립니다! 남은 호랑이도 긴장하세요!', { feat: 'badge', channel: 3 }),
  dj('did_badge_all', '호랑이 배지 열다섯 개를 다 모은 분, 안암에는 이제 숨을 곳이 없네요.', { feat: 'badge_all' }),
  dj('did_board', '대자보를 끝까지 읽은 분의 사연입니다. 글쓴이가 가장 기뻐하겠네요.', { feat: 'board' }),
  dj('did_view', '전망대에 다녀온 분, 본인 강의실 창문은 찾으셨나요?', { feat: 'view' }),
  dj('did_codex', '고대 생활 도감을 채우는 분, 졸업 요건보다 진도가 빠르시네요.', { feat: 'codex' }),
];

export interface Moment {
  readonly channel: ChannelId;
  readonly part: DayPart;
  readonly sky: Sky;
  readonly zone: ZoneId | null;
  /** What is not known here fits no line that asks for it. Minutes since midnight. */
  readonly clock?: number;
  readonly spots?: readonly SpotId[];
  readonly feats?: ReadonlySet<FeatId>;
  /** Feats that nobody has talked about yet. */
  readonly fresh?: ReadonlySet<FeatId>;
}

export function fits(line: DjLine, m: Moment): boolean {
  return (line.channel === undefined || line.channel === m.channel)
    && (line.parts === undefined || line.parts.includes(m.part))
    && (line.sky === undefined || line.sky.includes(m.sky))
    && (line.zone === undefined || line.zone === m.zone)
    && (line.spot === undefined || m.spots?.includes(line.spot) === true)
    && (line.hours === undefined || (m.clock !== undefined && m.clock >= line.hours[0] && m.clock < line.hours[1]))
    && (line.feat === undefined || m.feats?.has(line.feat) === true);
}

/**
 * What the player has just done counts most, then this very place and the few minutes of a sunset, then the rain, older deeds, the station
 * and the hour.
 */
const weightOf = (line: DjLine, m: Moment): number =>
  1 + (line.feat ? (m.fresh?.has(line.feat) ? 200 : 5) : 0) + (line.zone || line.spot ? 19 : 0) + (line.hours ? 19 : 0)
  + (line.sky?.length === 1 && line.sky[0] === 'rain' ? 5 : 0) + (line.channel ? 3 : 0) + (line.parts ? 2 : 0);

/** Lines that are not repeated until this many others have been heard. */
export const MEMORY = 20;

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

    let left = safeClamp(this.#rng(), 0, 0.999999, 0) * pool.reduce((sum, l) => sum + weightOf(l, m), 0);
    return pool.find((l) => (left -= weightOf(l, m)) < 0) ?? pool[pool.length - 1]!;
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
