/** Version 3, and behind it version 4. Names and numbers come from the modules that own them. */

import { ACE_TITLE, COURSES } from '../../gameplay/campus_running_club/catalog.ts';
import { LINE_SIGNS } from '../../places/anam_bus_shelters/sites.ts';
import { BIKES_PER_STATION } from '../../places/campus_bike_stations/sites.ts';
import { BOOTH_COUNT } from '../../places/campus_club_fair/sites.ts';
import { TRUCK_SITES } from '../../places/ku_signature_props/sites.ts';
import { BIKE_STATIONS, EXIT_SITES, FAIR_CLOSES_MIN, FAIR_OPENS_MIN, PATIO_CLOSES_MIN, PATIO_OPENS_MIN, PATIO_SITES, STALL_SITES } from '../campus_life_sfx/sites.ts';
import type { DjLine } from './lines.ts';
import { LINES_V4 } from './lines_v4.ts';
import { linesOf, type Row } from './table.ts';

const count = (n: number): string => ['한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열'][n - 1] ?? String(n);
const exits = (station: string): string => count(EXIT_SITES.filter((q) => q.station === station).length);
const patios = (district: string): string => count(PATIO_SITES.filter((q) => q.district === district).length);
const price = (kind: string): string => STALL_SITES.find((q) => q.kind === kind)!.priceWon.toLocaleString('ko-KR') + '원';
const { seoul_273: BRANCH, seoul_144: TRUNK } = LINE_SIGNS, B273 = `초록 ${BRANCH.kind} ${BRANCH.number}번`;
const [LOOP, TRAIL, STREET] = COURSES;
const BOOTHS = count(BOOTH_COUNT), RUNS = count(COURSES.length), STARS = count(COURSES.length * 3);

type Hours = readonly [number, number];
const FAIR: Hours = [FAIR_OPENS_MIN, FAIR_CLOSES_MIN], CAFE: Hours = [PATIO_OPENS_MIN, PATIO_CLOSES_MIN], LAST: Hours = [1320, 1440];

/** Everything in DJ_LINES behind the first 122 lines: the sixty lines of version 3, unchanged, and then LINES_V4. */
export const LINES_V3: readonly DjLine[] = [...linesOf([
  // 89.1 KUBS
  ['fair_open', `동아리 박람회 부스 ${BOOTHS} 곳이 열려 있습니다. 한 바퀴 돌아볼까요?`, 'flash', 1, FAIR],
  ['fair_band', '민주광장 밴드 부스에서 합주 체험을 합니다.', 'flash', 1, 'minju_plaza', FAIR],
  ['fair_two', '동아리 두 곳이 고민이라면 시간표부터 펴 보세요.', 1, 'club_fair', FAIR],
  ['fair_ask', '부스 앞에서 망설이는 분, 설명만 듣고 가셔도 됩니다.', 1, 'club_fair', FAIR],
  ['fair_photo', '본관 앞 호영회 부스에 필름 사진이 걸렸습니다.', 1, 'main_hall', FAIR],
  ['fair_books', '안암나눔 부스에서 헌 교재를 모읍니다. 밑줄은 그대로 두세요.', 1, 'main_hall', FAIR],
  ['fair_robot', '중앙광장 KU-BOT 부스에서 로봇팔과 악수해 보세요.', 1, 'central_plaza', FAIR],
  ['truck_two', `크림슨 푸드트럭 ${count(TRUCK_SITES.length)} 대, 민주광장과 하나스퀘어에 있습니다.`, 'flash', 1, 'lunch'],
  ['truck_west', '민주광장 서쪽 푸드트럭입니다. 줄은 한쪽으로 서 주세요.', 1, 'truck_minju', FAIR],
  ['truck_lab', '하나스퀘어 푸드트럭입니다. 실험 가운은 벗고 오셨나요?', 1, 'truck_hana', FAIR],
  ['run_open', `러닝 크루 타임어택은 ${RUNS} 코스입니다. 신발 끈부터 묶으세요.`, 'flash', 1, 'afternoon'],
  ...COURSES.map((c): Row => ['run_' + c.id, `${c.name}, ${c.place}에서 ${c.lengthM}미터입니다.`, 1, 'run_start']),
  ['run_line', '러닝 크루 출발점입니다. 발목부터 풀고 시작하세요.', 1, 'run_start'],
  ['anam_exits', `안암역 출구는 ${exits('anam')} 곳입니다. 약속은 번호까지 정해 두세요.`, 1, 'anam_station'],
  ['ku_exits', `고려대역 출구는 ${exits('korea_univ')} 곳입니다. 나가기 전에 지도를 보세요.`, 1, 'ku_station'],
  ['ku_bus', `고려대역 승차대에는 ${B273}이 섭니다.`, 'flash', 1, 'ku_station'],
  ['line6_next', '안암역과 고려대역은 6호선으로 한 정거장입니다.', 1, 'ku_station'],
  ['line6_class', '6호선 통학생 여러분, 계단에서는 휴대폰을 넣어 두세요.', 1, 'morning'],
  ['bus_colours', `${B273}은 안암역, 파랑 ${TRUNK.kind} ${TRUNK.number}번은 안암오거리입니다.`, 'flash', 1, 'morning'],
  ['bike_six', `따릉이 대여소는 ${count(BIKE_STATIONS.length)} 곳, 한 곳에 ${count(BIKES_PER_STATION)} 대씩 있습니다.`, 'flash', 1, 'morning', 'dry'],
  ['bike_gate', `정문 따릉이 대여소는 ${BIKE_STATIONS.find((q) => q.id === 'main_gate')!.number}입니다. 반납도 잊지 마세요.`, 1, 'main_gate'],
  ['bike_saddle', '따릉이는 안장 높이부터 맞추세요. 언덕은 그다음입니다.', 1, 'bike_station'],
  ['toast_price', `정문 앞 고대토스트는 ${price('toast')}입니다. 1교시 전에 어떠세요?`, 1, 'main_gate', 'morning'],

  // 93.5 로파이
  ['patio_ten', `안암 카페 테라스는 ${count(PATIO_SITES.length)} 곳입니다. 오늘은 바깥에 앉아 볼까요.`, 2, 'afternoon', 'dry'],
  ['patio_ice', '테라스에 앉은 분, 얼음이 녹는 속도로 한 곡 드립니다.', 2, 'cafe_patio', 'dry', CAFE],
  ['patio_lamp', '테라스 탁자에 등이 켜졌습니다. 책은 잠깐 덮어도 됩니다.', 2, 'cafe_patio', 'evening', 'dry'],
  ['patio_four', `참살이길 테라스 ${patios('chamsari')} 곳, 빈 의자가 보이면 잠깐 앉으세요.`, 2, 'chamsari', 'dry', CAFE],
  ['patio_law', `법후 테라스 ${patios('beophu')} 곳에도 커피 한 잔의 시간이 흐릅니다.`, 2, 'beophu', 'dry', CAFE],
  ['patio_wet', '젖은 테라스는 쉬게 두고, 오늘은 카페 안쪽에 앉으세요.', 2, 'cafe_patio', 'rain'],
  ['rain_cup', '비 오는 날 카페에서는 잔 내려놓는 소리도 음악 같습니다.', 2, 'rain'],
  ['rain_glass', '스마트 승차대에 빗방울이 맺힙니다. 한 곡 듣고 타세요.', 2, 'rain'],
  ['rain_roof', '안암역 승차대 지붕 아래라면 우산은 잠깐 접어도 됩니다.', 2, 'anam_station', 'rain'],
  ['last_train', '6호선 막차를 기다리는 분께 조용한 곡을 드립니다.', 2, LAST],
  ['last_anam', '안암역 계단을 내려가는 분, 막차 시간을 한 번 더 보세요.', 2, 'anam_station', LAST],
  ['last_ku', '고려대역의 늦은 밤, 막차 전에 한 곡 놓고 갑니다.', 2, 'ku_station', LAST],
  ['clock_lit', '불 켜진 시계탑이 늦은 시간을 알려 줍니다.', 2, 'night'],
  ['clock_minju', '민주광장 시계탑 종소리가 이 곡에 섞일지도 모릅니다.', 2, 'minju_plaza', 'late'],
  ['bike_slow', '따릉이로 돌아가는 밤, 페달은 이 박자보다 느려도 좋습니다.', 2, 'bike_station', 'late', 'dry'],
  ['run_breath', '달리기를 마친 분, 숨을 고를 때까지 함께할게요.', 2, 'run_start'],
  ['tent_price', `안암역 포차 어묵과 우동은 ${price('tent')}입니다. 식기 전에 드세요.`, 2, 'anam_station', 'late'],
  ['fair_over', '박람회가 끝난 광장이 조용합니다. 남은 밤은 음악이 채울게요.', 2, 'club_fair', [FAIR_CLOSES_MIN, 1440]],

  // 101.9 응원가
  ['cheer_booth', '민주광장 응원단 부스의 큰북, 한 번 치고 이름을 외치세요!', 3, 'minju_plaza', FAIR],
  ['cheer_join', '응원단이 신입 부원을 기다립니다! 목청만 가져오세요!', 3, FAIR],
  ['cheer_fair', `부스 ${BOOTHS} 곳을 도는 분들께 북 ${BOOTHS} 번 드립니다!`, 3, 'club_fair', FAIR],
  ['cheer_scarf', '굿즈 부스에서 크림슨 머플러를 둘러 보세요!', 3, 'central_plaza', FAIR],
  ['cheer_start', '러닝 크루가 출발선에 섰습니다! 셋, 둘, 하나, 스프린트!', 3, 'run_start'],
  ['cheer_gold', `크림슨 루프 ${LOOP!.goldS}초 안이면 별 세 개! 끝까지 갑시다!`, 3, 'main_hall'],
  ['cheer_trail', `다람쥐길 트레일 ${TRAIL!.lengthM}미터! 응원은 결승선까지 갑니다!`, 3, 'inchon_hill'],
  ['cheer_street', `정문에서 참살이길까지 ${STREET!.lengthM}미터! 이 박자로 달립시다!`, 3, 'main_gate'],
  ['cheer_stars', `러닝 크루 ${RUNS} 코스에 별 ${STARS} 개! 오늘은 몇 개입니까?`, 3, 'afternoon'],
  ['cheer_truck', '응원 연습 전에 든든하게! 크림슨 푸드트럭이 옆에 있습니다!', 3, 'truck_minju', FAIR],
  ['cheer_queue', '하나스퀘어 푸드트럭 줄도 응원석입니다! 박자 맞춰 봅시다!', 3, 'truck_hana', FAIR],
  ['cheer_ku', '고려대역으로 올라온 분들, 계단 끝에서 박수 세 번!', 3, 'ku_station'],
  ['cheer_line6', '6호선 응원단, 안암역 도착! 출구에서 구호 한 번 맞춥시다!', 3, 'anam_station'],
  ['cheer_bike', '따릉이 페달에 북소리를 얹습니다! 내리막은 브레이크부터!', 3, 'bike_station'],
  ['cheer_patio', '테라스에 앉은 분들도 응원단입니다! 잔은 내려놓고 박수!', 3, 'cafe_patio', CAFE],
  ['cheer_steps', '강의 끝난 오후, 계단 내려가는 발소리가 행진 북 같습니다!', 3, 'afternoon'],
  ['cheer_lunch', '점심시간 캠퍼스에 활기가 돕니다! 밥심으로 크게 외칩시다!', 3, 'lunch'],
]), ...LINES_V4];

/** Answers to the deeds of newFeatsOf(). */
export const REACTIONS_V3: readonly DjLine[] = linesOf([
  ['did_club', '동아리 박람회에 다녀온 분의 사연입니다. 신청서를 두 장 썼답니다.', 'club'],
  ['did_club_all', `박람회 부스 ${BOOTHS} 곳을 모두 돈 분, 이제 시간표가 문제네요.`, 'club_all'],
  ['did_run3', '러닝 크루 코스에서 별 세 개를 받은 분, 물부터 드세요.', 'run3'],
  ['did_run3_cheer', '러닝 크루에서 별 세 개가 나왔습니다! 박수 보냅니다!', 'run3', 3],
  ['did_run_all', `별 ${STARS} 개를 모두 모은 ${ACE_TITLE}께 이 곡을 띄웁니다.`, 'run_all'],
  ['did_ace_cheer', `${ACE_TITLE}가 나왔습니다! 별 ${STARS} 개에 북 ${STARS} 번!`, 'run_all', 3],
]);
