/** What the six clubs say: on their banner, on the poster beside the counter and on the card that E opens. */
import type { BoothKind } from './sites.ts';

export interface BoothText {
  readonly id: BoothKind;
  /** Whole banner. Name and call are its two halves. */
  readonly banner: string;
  readonly name: string;
  readonly call: string;
  /** Kind of club, at the head of the card. */
  readonly kind: string;
  /** Large words of the poster, and the three lines below them. */
  readonly poster: { readonly head: readonly [string, string]; readonly rows: readonly [string, string, string] };
  /** Words on the cloth of the counter. */
  readonly cloth: string;
  readonly body: readonly string[];
  /** What visitors can try at the counter. */
  readonly tryOut: string;
  readonly sign: string;
}

const text = (id: BoothKind, name: string, call: string, more: Omit<BoothText, 'id' | 'name' | 'call' | 'banner'>): BoothText => ({ id, name, call, banner: name + ' · ' + call, ...more });

/** In the order of BOOTH_SITES. */
export const BOOTH_TEXTS: readonly BoothText[] = [
  text('cheer', '민족고대 응원단', '신입 부원 모집', {
    kind: '응원',
    poster: { head: ['목청만', '가져오세요'], rows: ['동작은 첫날부터', '박자는 큰북이', '목캔디는 상시 제공'] },
    cloth: '입실렌티 체이홉',
    body: [
      '북을 한 번 치면 광장 건너편에서도 고개를 돌립니다. 두 번 치면 이미 부원입니다.',
      '몸치도 환영합니다. 천 명이 함께 틀리면 그게 안무가 됩니다.',
      '연습은 저녁에 하고, 목소리는 다음 날 돌아옵니다.',
    ],
    tryOut: '큰북 한 번 치고 자기 이름 외치기',
    sign: '단복 다림질 당번 올림',
  }),
  text('band', '중앙밴드 크림슨', '정기공연 & 합주 체험', {
    kind: '록밴드',
    poster: { head: ['크림슨', '정기공연'], rows: ['기타 줄은 여섯', '앙코르는 두 곡', '귀마개 나눠 드림'] },
    cloth: 'CRIMSON',
    body: [
      '합주실은 지하에 있습니다. 악보를 못 읽어도 소리를 따라오면 금방 찾습니다.',
      '드럼은 늘 급하고 베이스는 늘 부족합니다. 베이스를 칠 줄 안다면 지금 말씀해 주세요.',
      '첫 합주곡은 코드 네 개면 됩니다. 나머지는 조명과 자신감이 채웁니다.',
    ],
    tryOut: '드럼 여덟 마디, 틀려도 끝까지',
    sign: '앰프를 나른 사람 일동',
  }),
  text('photo', '고대 사진동아리 호영회', '캠퍼스 필름 전시', {
    kind: '사진',
    poster: { head: ['필름으로 본', '우리 학교'], rows: ['흑백 서른여섯 장', '암실 견학 가능', '눈 감은 사진 보관 중'] },
    cloth: '호영회 필름전',
    body: [
      '서른여섯 장을 다 찍어야 한 장이 보입니다. 그래서 셔터를 누르기 전에 한 번 더 봅니다.',
      '이번 전시는 같은 돌계단을 아침, 점심, 해 질 녘에 찍은 사진들입니다.',
      '암실 불이 꺼져 있으면 문을 열지 말아 주세요. 지난번에 열린 문으로 가을이 통째로 날아갔습니다.',
    ],
    tryOut: '필름 카메라로 본관 한 컷',
    sign: '현상액 냄새가 밴 회원들',
  }),
  text('robotics', 'KU-BOT', '자율주행 & 로보틱스 데모', {
    kind: '로보틱스 학회',
    poster: { head: ['스스로 달리는', '작은 차'], rows: ['라이다로 길 찾기', '로봇팔 악수 체험', '납땜 교육 매주'] },
    cloth: 'KU-BOT LAB',
    body: [
      '트랙을 도는 작은 차는 사람 손 없이 달립니다. 가끔 다람쥐를 보고 멈추는데, 그건 의도한 기능입니다.',
      '로봇팔은 악수를 할 줄 압니다. 놓는 법은 어제 배웠습니다.',
      '전공은 상관없습니다. 나사를 떨어뜨려도 찾을 때까지 같이 찾는 분이면 됩니다.',
    ],
    tryOut: '로봇팔과 악수하고 트랙 한 바퀴 구경',
    sign: '배터리를 충전하는 새벽조',
  }),
  text('volunteer', '안암나눔 봉사단', '지역사회 멘토링', {
    kind: '봉사',
    poster: { head: ['한 시간이면', '충분합니다'], rows: ['초등 공부 멘토링', '어르신 말벗', '헌 교재 모으기'] },
    cloth: '안암나눔',
    body: [
      '토요일 오전에 동네 아이들과 숙제를 합니다. 분수 나눗셈은 대학생도 다시 배웁니다.',
      '어르신 댁에 가면 도와드린 것보다 더 많은 반찬을 들고 나옵니다.',
      '다 본 교재는 탁자 옆 상자에 넣어 주세요. 밑줄은 다음 사람에게 힌트가 됩니다.',
    ],
    tryOut: '응원 쪽지 한 장 써서 나무에 달기',
    sign: '토요일에 일찍 일어나는 사람들',
  }),
  text('goods', '고연전 굿즈', '크림슨 머플러 & 배지', {
    kind: '굿즈 부스',
    poster: { head: ['두르면', '응원석'], rows: ['크림슨 머플러', '호랑이 배지', '응원 머그'] },
    cloth: '필승 전승 압승',
    body: [
      '머플러는 겨울에 따뜻하고 가을에는 시끄럽습니다. 흔드는 법은 응원단 부스에서 알려 드립니다.',
      '호랑이 배지는 표정이 조금씩 다릅니다. 시험 기간의 자기 얼굴과 닮은 것을 고르세요.',
      '수익은 다음 정기전 응원 도구를 마련하는 데 씁니다.',
    ],
    tryOut: '머플러 둘러 보고 거울 앞에서 한 번 흔들기',
    sign: '재고를 세다 잠든 판매팀',
  }),
];
