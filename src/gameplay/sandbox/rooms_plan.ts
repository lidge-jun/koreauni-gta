/** What can be done where inside the buildings, and who is there. Everything is in the frame of the building, as its model was made: x along the front, y up, z towards the viewer. */
import type { ArchetypeKey } from '../../contracts/archetypes.ts';

type P3 = readonly [x: number, y: number, z: number];
/** coffee: buy and run; sit: a chair that heals; look: read or watch something. */
export interface RoomSpot { readonly id: string; readonly does: 'piano' | 'coffee' | 'sit' | 'look'; readonly title: string; readonly verb: string; readonly at: P3; readonly radius?: number; /** direction of the chair */ readonly yaw?: number; /** as on the menu behind the counter */ readonly price?: number; /** gives a credit the first time */ readonly credit?: true; readonly lines: readonly string[] }
export interface Person { readonly at: P3; /** direction of the face: 0 looks along -z, positive turns left */ readonly yaw: number; readonly who?: ArchetypeKey; /** walks to here and back */ readonly to?: readonly [x: number, z: number] }
/** Somebody on a chair of the model: place of the chair, and its turn. A chair without a turn faces +z. */
export type Sitter = readonly [x: number, y: number, z: number, turn: number];
export interface RoomPlan {
  /** an anchor of the place with its pose in the frame of the building */ readonly ref: { readonly anchor: string; readonly at: P3; readonly yaw: number };
  readonly middle: readonly [x: number, z: number]; readonly spots: readonly RoomSpot[]; readonly people: readonly Person[]; readonly sitters: readonly Sitter[];
}
const Q = Math.PI / 2, BACK = Math.PI, LEFT = Q, RIGHT = -Q;
const BARISTA = ['얼음은 덜 드릴까요? 시험 기간엔 다들 더 달라고 하셔서요.', '텀블러 할인은 다음에 꼭 챙겨 가세요.', '샷 추가는 과제 제출일에만 권합니다.'] as const;
/** Both chairs of a small table. */
const pair = (x: number, y: number, z: number, d: number): readonly Sitter[] => [[x - d, y, z, Q], [x + d, y, z, -Q]];

export const PLACES: Readonly<Record<string, RoomPlan>> = {
  hana_square: {
    ref: { anchor: 'hana.cafe', at: [-3, 2.2, -42.2], yaw: 0.9 }, middle: [-40, -38],
    spots: [
      { id: 'hana.piano', does: 'piano', title: '피아노 라운지', verb: '피아노 치기', at: [-47.1, 2.36, -30.2], radius: 2.1, lines: ['틀린 음도 자신 있게 누르면 재즈입니다.', '옆 테이블이 노트북을 덮고 듣습니다.', '과제는 멈춰도 왼손은 멈추지 않습니다.'] },
      { id: 'hana.cafe', does: 'coffee', title: '하나스퀘어 카페', verb: '아이스 아메리카노 사기', price: 2000, at: [-8.4, 2.2, -46], lines: BARISTA },
      { id: 'hana.exhibition', does: 'look', title: '하나스퀘어 전시홀', verb: '전시 보기', at: [-46.4, 2.2, -45], radius: 2.6, credit: true, lines: ['공대생이 만든 의자입니다. 앉지 말라고 적혀 있습니다.', '작품 설명보다 큐알 코드가 더 큽니다.', '방명록 마지막 줄은 "팀플 왔다가 봄"입니다.'] },
      { id: 'hana.map', does: 'look', title: '하나스퀘어 층별 안내', verb: '안내도 보기', at: [-107.8, 6.32, -44.6], lines: ['지하 1층에 카페, 전시홀, 피아노 라운지, 과학도서관 연결 통로가 있습니다.', '지금 서 있는 곳은 1층입니다. 지하인데 하늘이 보여도 놀라지 마세요.'] },
    ],
    people: [
      { at: [-10.2, 2.2, -48.1], yaw: BACK, who: 'shopkeeper' }, { at: [-11.4, 2.2, -45.95], yaw: 0 }, { at: [-49.6, 2.2, -33.6], yaw: BACK }, { at: [-46.3, 2.2, -33.7], yaw: BACK - 0.4 },
      { at: [-52, 2.2, -37.9], yaw: RIGHT, to: [-6, -37.9] }, { at: [-14, 2.2, -36.3], yaw: LEFT, to: [-37, -36.3] }, { at: [-55, 2.2, -46.2], yaw: 0 }, { at: [-112.5, 6.32, -35.5], yaw: -2.2 },
    ],
    sitters: [...pair(-14.4, 2.2, -43, 0.75), [-10.85, 2.2, -42.6, -Q], [-9.55, 2.2, -43, Q], ...pair(-6, 2.2, -42.6, 0.75)],
  },
  science_library: {
    ref: { anchor: 'library.lobby', at: [0, 9.8, 9.5], yaw: Math.PI }, middle: [0, 12],
    spots: [
      { id: 'sci.alpha', does: 'sit', title: '알파 라운지', verb: '공부하기', at: [-15.2, 9.8, 10.4], yaw: LEFT, credit: true, lines: ['긴 책상의 끝자리는 늘 비어 있습니다. 콘센트가 없기 때문입니다.', '맞은편 사람도 같은 문제에서 멈춰 있습니다.', '인공지능이 푼 풀이를 사람이 검산하는 중입니다.'] },
      { id: 'sci.infinity', does: 'sit', title: '인피니티 라운지', verb: '잠깐 쉬기', at: [23.4, 9.8, 15.4], yaw: 0, lines: ['잠깐이라는 말의 단위는 한 시간입니다.', '화분이 이 건물에서 가장 푹 쉬고 있습니다.'] },
      { id: 'sci.stacks', does: 'look', title: '과학도서관 서가', verb: '책 고르기', at: [38, 9.8, 15.8], radius: 2.4, lines: ['표지가 가장 낡은 책이 가장 믿을 만합니다.', '대출 예약 순번 11번. 종강 뒤에 만나요.'] },
      { id: 'sci.desk', does: 'look', title: '과학도서관 안내', verb: '안내도 보기', at: [0, 9.8, 16], radius: 2.2, lines: ['왼쪽은 인피니티 라운지, 오른쪽은 알파 라운지, 지하는 하나스퀘어로 이어집니다.', '자리 예약은 앱에서, 자리 지키기는 본인이.'] },
    ],
    people: [{ at: [-0.6, 9.8, 19.2], yaw: 0, who: 'shopkeeper' }, { at: [-9, 9.8, 10.6], yaw: RIGHT, to: [7, 11.8] }, { at: [-17.2, 9.8, 7.4], yaw: RIGHT }, { at: [-16.1, 9.8, 7.5], yaw: LEFT }, { at: [17.2, 9.8, 6.4], yaw: 2.4 }, { at: [43, 9.8, 15.9], yaw: BACK }],
    sitters: [...([[0, -1], [0, 1], [2, 1], [3, -1], [4, 1], [6, -1]] as const).map(([k, e]): Sitter => [-25.8 + k * 1.42, 9.8, 10.4 + e, e > 0 ? Math.PI : 0])],
  },
  sk_future: {
    ref: { anchor: 'sk_future.front', at: [0, -1.12, 5.2], yaw: 0 }, middle: [2, -20],
    spots: [
      { id: 'sk.study', does: 'sit', title: 'SK미래관 스터디 라운지', verb: '공부하기', at: [23.6, 0, -15.6], yaw: LEFT, credit: true, lines: ['토론 수업 준비가 토론보다 깁니다.', '캐럴 예약은 5분 만에 끝났습니다. 라운지는 언제나 열려 있습니다.', '계획표를 예쁘게 만드느라 계획이 끝났습니다.'] },
      { id: 'sk.cafe', does: 'coffee', title: 'SK미래관 2층 카페', verb: '아이스 아메리카노 사기', price: 2500, at: [8.2, 5.5, -41.2], lines: BARISTA },
      { id: 'sk.guide', does: 'look', title: 'SK미래관 층별 안내', verb: '안내도 보기', at: [-7.6, 0, -16.2], lines: ['1층 라운지, 2층 카페, 위로는 세미나실과 캐럴입니다.', '강의실 번호가 헷갈리면 자주색 벽을 찾으세요.'] },
    ],
    people: [{ at: [8.6, 5.5, -43.6], yaw: BACK, who: 'shopkeeper' }, { at: [9.9, 5.5, -41], yaw: 0 }, { at: [-21, 0, -11.6], yaw: RIGHT, to: [4.5, -11.6] }, { at: [-6.6, 0, -20.4], yaw: RIGHT }, { at: [-5.5, 0, -20.6], yaw: LEFT }, { at: [6.4, 0, -21], yaw: 0, to: [6.4, -39] }, { at: [26, 0, -20.9], yaw: 0 }],
    sitters: [[19.18, 0, -14.88, Math.PI], [20.02, 0, -16.32, 0], [21.82, 0, -14.88, Math.PI], [27.58, 0, -16.32, 0], [28.42, 0, -14.88, Math.PI], [30.22, 0, -16.32, 0]],
  },
  samsung_centennial: {
    ref: { anchor: 'samsung_centennial.front', at: [-2.4, -1.305, 6.1], yaw: 0 }, middle: [0, -24],
    spots: [
      { id: 'samsung.cafe', does: 'coffee', title: '삼성관 로비 카페', verb: '아이스 아메리카노 사기', price: 2500, at: [-18.8, 0, -26.8], lines: BARISTA },
      { id: 'samsung.museum', does: 'look', title: '고려대학교 박물관', verb: '전시 보기', at: [17.8, 0, -30.6], radius: 3, credit: true, lines: ['청자의 빛깔 앞에서는 과제 마감도 잠깐 조용해집니다.', '천 년 버틴 항아리와 사흘 버틴 팀플을 비교하게 됩니다.', '유리에 비친 사람은 전시품이 아닙니다.'] },
      { id: 'samsung.lounge', does: 'sit', title: 'C-LOUNGE', verb: '공부하기', at: [0.2, 0, -38.4], yaw: 0, credit: true, lines: ['노란 칸막이 안은 전부 통화 중입니다.', '노트북 배터리 9%. 집중력도 비슷합니다.', '화상 면접 보는 사람이 상의만 정장입니다.'] },
    ],
    people: [{ at: [-19, 0, -28.63], yaw: BACK, who: 'shopkeeper' }, { at: [-15.9, 0, -26.7], yaw: 0 }, { at: [-15.5, 0, -25.7], yaw: 0.2 }, { at: [14.6, 0, -30.9], yaw: 0 }, { at: [16.8, 0, -18.2], yaw: BACK }, { at: [3.2, 0, -28], yaw: -1.9 }, { at: [4.3, 0, -28.4], yaw: 1.25 }, { at: [-5, 0, -20], yaw: BACK, to: [-3.5, -30] }],
    sitters: [[-23.92, 0, -20.4, Q], ...pair(-18, 0, -20.4, 0.72), [-22.48, 0, -22.8, -Q], [-13.72, 0, -20.4, Q], [-21.32, 0, -25.2, Q]],
  },
  lg_posco: {
    ref: { anchor: 'lobby', at: [0, 0, -8], yaw: 0 }, middle: [2, -20],
    spots: [
      { id: 'posco.board', does: 'look', title: 'LG-POSCO경영관 안내', verb: '안내도 보기', at: [5.2, 0, -4.9], lines: ['로비는 3층입니다. 안암의 언덕이 층수를 바꿔 놓았습니다.', '계단을 내려가면 홀과 라운지가 나옵니다.'] },
      { id: 'posco.cafe', does: 'coffee', title: '경영관 카페', verb: '아이스 아메리카노 사기', price: 2500, at: [-17.6, -3.1, -27.6], lines: BARISTA },
      { id: 'posco.lounge', does: 'sit', title: '경영관 라운지', verb: '잠깐 쉬기', at: [15.1, -3.1, -36.3], yaw: RIGHT, lines: ['옆 테이블의 창업 아이템을 세 번째 듣고 있습니다.', '소파가 이 건물에서 가장 좋은 투자였습니다.', '케이스 스터디의 결론은 언제나 소통 부족입니다.'] },
    ],
    people: [{ at: [-19.25, -3.1, -27.4], yaw: RIGHT, who: 'shopkeeper' }, { at: [-17.4, -3.1, -25.6], yaw: LEFT }, { at: [-6, 0, -9.4], yaw: RIGHT, to: [12, -9.4] }, { at: [10.6, -3.1, -33], yaw: RIGHT }, { at: [11.7, -3.1, -33.2], yaw: LEFT }, { at: [-10, 0, -21], yaw: 0 }],
    sitters: [[16.2, -3.1, -35.58, Math.PI], [17, -3.1, -37.02, 0], [20.8, -3.1, -36.68, Math.PI], [24.6, -3.1, -37.02, 0], [23.8, -3.1, -35.58, Math.PI], [28.6, -3.1, -36.68, Math.PI]],
  },
  central_library: {
    ref: { anchor: 'lobby', at: [0, 0, -7], yaw: 0 }, middle: [8, -14],
    spots: [
      { id: 'central.reading', does: 'sit', title: '중앙도서관 제1열람실', verb: '열람하기', at: [30, 0, -8], yaw: LEFT, credit: true, lines: ['책장 넘기는 소리만으로 시험 기간인지 알 수 있습니다.', '예약 앱은 만석인데 앉아 있는 건 가방뿐입니다.', '사십 분째 같은 쪽입니다. 그래도 자세는 좋습니다.', '옆자리 귀마개 상자가 벌써 비었습니다.'] },
      { id: 'central.forest', does: 'sit', title: '포레스트존', verb: '잠깐 쉬기', at: [-13.4, 0, -15.4], yaw: LEFT, lines: ['나무 냄새가 나는 것 같습니다. 새 가구 냄새입니다.', '숲에서는 휴대폰도 무음입니다.'] },
      { id: 'central.guide', does: 'look', title: '중앙도서관 안내', verb: '안내도 보기', at: [-4.4, 0, -7.6], lines: ['오른쪽 열람실, 왼쪽 포레스트존, 계단 위 2층 자료실입니다.', '반납은 언제나 받습니다. 연체도 언제나 기억합니다.'] },
    ],
    people: [{ at: [-9.75, 0, -19.4], yaw: RIGHT, who: 'shopkeeper' }, { at: [-7, 0, -19.6], yaw: LEFT }, { at: [10.6, 0, -18.6], yaw: BACK, to: [10.6, -9] }, { at: [-14.2, 0, -11.8], yaw: 0.6 }, { at: [24.4, 0, -14], yaw: BACK }, { at: [35.6, 0, -27.6], yaw: 0, to: [35.6, -6] }],
    sitters: [[26.45, 0, -8.88, 0], [28.35, 0, -7.12, Math.PI], [31.65, 0, -8.88, 0], [33.55, 0, -7.12, Math.PI], [27.4, 0, -12.48, 0], [26.45, 0, -10.72, Math.PI], [33.55, 0, -12.48, 0], [27.4, 0, -3.52, Math.PI], [27.4, 0, -19.88, 0], [31.65, 0, -18.12, Math.PI]],
  },
  'media-hall': {
    ref: { anchor: 'lobby', at: [10.5, 0, -4.6], yaw: Q }, middle: [5, 0],
    spots: [
      { id: 'media.works', does: 'look', title: '미디어관 학생 작품', verb: '전시 보기', at: [-3.6, 0, -11.3], radius: 2.4, lines: ['편집본은 3분, 제작 뒷이야기는 세 시간입니다.', '모형 속 사람들도 촬영 순서를 기다리고 있습니다.', '제목은 "최종_진짜최종"입니다.'] },
      { id: 'media.lounge', does: 'sit', title: '미디어관 라운지', verb: '잠깐 쉬기', at: [4.6, 0, 10.2], yaw: BACK, lines: ['옆자리에서 자막을 한 글자씩 맞추고 있습니다.', '쉬는 장면도 컷 편집하면 3초입니다.'] },
    ],
    people: [{ at: [-5.6, 0, -11], yaw: 0 }, { at: [5.6, 0, -13.6], yaw: 0 }, { at: [14.4, 0, -3.2], yaw: LEFT, to: [-1, -3.8] }, { at: [10, 0, 9.4], yaw: RIGHT }, { at: [11, 0, 9.6], yaw: LEFT }],
    sitters: [[-4.4, 0, 9.2, 1.76], [1.3, 0, 8.12, -0.18], [1.3, 0, 9.66, 3.14], [8.66, 0, 8.9, -1.37], [7.9, 0, 11.07, 0.15], [7.04, 0, 14.4, 1.36], [8.58, 0, 14.4, -1.57], [13.9, 0, 12.29, 3.0]],
  },
  jeonggyeong: {
    ref: { anchor: 'front', at: [0, 0, 2.6], yaw: 0 }, middle: [0, -34],
    spots: [
      { id: 'sangnam.study', does: 'sit', title: '상남정경관 열람실', verb: '열람하기', at: [4.6, 0, -36.1], yaw: RIGHT, credit: true, lines: ['칸막이 너머로 한숨이 규칙적으로 들립니다.', '헌법 판례와 수요 곡선이 한 책상에 있습니다.', '형광펜이 칠해지지 않은 줄을 찾는 편이 빠릅니다.'] },
      { id: 'sangnam.glass', does: 'sit', title: '유리 라운지', verb: '잠깐 쉬기', at: [3.8, 0, -66.6], yaw: RIGHT, lines: ['밖에서도 쉬는 모습이 잘 보입니다. 당당하게 쉬세요.', '햇빛이 과제 화면을 가려 줍니다. 고마운 일입니다.'] },
      { id: 'sangnam.tiger', does: 'look', title: '로비 호랑이', verb: '호랑이 보기', at: [-7, 0, -16.6], lines: ['발을 만지면 시험을 잘 본다는 소문은 방금 생겼습니다.', '눈을 마주치면 출석을 부르는 것 같습니다.'] },
    ],
    people: [{ at: [0.4, 0, -22], yaw: 0, to: [0.4, -58] }, { at: [-2.6, 0, -4.2], yaw: RIGHT }, { at: [-1.5, 0, -4.4], yaw: LEFT }, { at: [-0.8, 0, -68], yaw: RIGHT }],
    sitters: [[4.66, 0, -34.4, 0], [6.9, 0, -32.4, Math.PI], [5.78, 0, -39.6, 0], [8.02, 0, -37.6, Math.PI], [-4.38, 0, -11.82, -Q], [-6.02, 0, -10.99, Q]],
  },
};
/** Maps of the campus on boards along its paths: place and direction of the front, as furnitureOf puts them up. */
export const BOARDS: readonly (readonly [x: number, z: number, yaw: number])[] = [[-686.06, -198.09, 2.472], [-678.35, 326.76, -2.631], [-600, 250, -1.467], [-640, 470, 1.9], [-150.62, -85.9, -0.418], [-221.89, -121.65, -2.253], [-42.8, -272.64, 2.422], [-111.82, -226.24, 0.329], [-288.25, 111.82, 0.857], [-240.62, 70.9, 0.882], [-593.66, 324.34, -2.652]];

