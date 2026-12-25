import type { Role } from '../../actors/npc_roles.ts';
import type {
  CampusZone,
  DialogueContext,
  NearbyLandmarkHint,
  StudentRank,
  TimeBand,
} from './types.ts';
import { pickDet } from './types.ts';

const ZONE_LABELS: Readonly<Record<CampusZone, string>> = {
  main_campus: '본캠',
  science: '이공계 캠퍼스',
  chamsari: '참살이길',
  beophu: '법후 골목',
  hospital: '안암병원 구역',
};

export const zoneLabelOf = (zone: CampusZone): string => ZONE_LABELS[zone];

export function speakerNameOf(role: Role, rank: StudentRank): { speaker: string; badge: string } {
  switch (role) {
    case 'student_m':
    case 'student_f':
    case 'student_padding':
      if (rank === 'senior') return { speaker: '고대 선배', badge: '선배' };
      if (rank === 'junior') return { speaker: '고대 후배', badge: '후배' };
      return { speaker: role === 'student_padding' ? '과잠 학우' : '고대 학생', badge: '학생' };
    case 'professor':
      return { speaker: '교수님', badge: '교수' };
    case 'guard':
      return { speaker: '경비원 아저씨', badge: '경비원' };
    case 'doctor':
      return { speaker: '의사 선생님', badge: '의사' };
    case 'nurse':
      return { speaker: '간호사 선생님', badge: '간호사' };
    case 'shopkeeper':
      return { speaker: '안암 사장님', badge: '상인' };
    case 'rider':
      return { speaker: '배달기사님', badge: '배달기사' };
  }
}

const ROLE_TIME_GREETINGS: Readonly<Record<Role, Readonly<Record<TimeBand, readonly string[]>>>> = {
  student_m: {
    morning: [
      '아침 1교시 진짜 죽겠네요… 중앙광장 지름길로 뛰는 중이에요!',
      '등굣길에 아아 한 잔 못 마시면 수업 때 바로 졸아요.',
    ],
    lunch: [
      '점심시간인데 학식 줄이 끝이 없네요. 참살이길로 내려갈까 봐요.',
      '오늘 점심 메뉴 뭐가 맛있을까요? 법후 백반집 갈까 고민 중이에요.',
    ],
    afternoon: [
      '오후 전공 끝나니까 머리가 멍하네요. 하나스퀘어에서 잠깐 쉴까 해요.',
      '과제 마감이 오늘 자정인데 아직 서론만 썼어요… 살려줘요.',
    ],
    late: [
      '이 밤에 중도 열람실 나오니까 공기가 확 차네요. 밤샘 동료 반가워요!',
      '심야에 참살이길 편의점 삼김 하나 먹으면 진짜 꿀맛이죠.',
    ],
  },
  student_f: {
    morning: [
      '좋은 아침이에요! 아침 등교 버스 놓칠 뻔해서 전력 질주했어요.',
      '아침 공기가 상쾌하네요. 오늘 출튀 없이 완주해 봐요!',
    ],
    lunch: [
      '점심 먹으러 가는 길이에요! 와플앨리 후식까지 완벽 코스로요.',
      '12시 땡 치자마자 나와야 자리 잡죠. 식사 챙겨 드셨어요?',
    ],
    afternoon: [
      '오후 팀플 끝나고 나니까 당 떨어졌어요. 안암책빵 빵 냄새가 부르네요.',
      '수업 사이 공강인데 어디서 쉬면 좋을지 고민 중이에요.',
    ],
    late: [
      '밤늦게까지 캠퍼스에 계시네요! 막차 시간 꼭 확인하세요.',
      '심야 캠퍼스 야경은 예쁜데 시험 기간엔 눈물이 나네요.',
    ],
  },
  student_padding: {
    morning: [
      '아침에 너무 추워서 과잠 위에 롱패딩까지 껴입었어요.',
      '등굣길 바람이 매섭네요! 따끈한 커피 한 잔이 시급합니다.',
    ],
    lunch: [
      '점심시간에 뜨끈한 국물 먹으러 가는 중이에요. 안암엔 맛집이 많죠.',
      '배고파서 현기증 나요… 팡이네분식 떡볶이 냄새 못 참겠어요!',
    ],
    afternoon: [
      '오후엔 이공계 언덕 오르는 게 제일 큰 운동이에요.',
      '공강 시간에 코노 가서 한 곡 뽑으면 스트레스 확 풀리더라고요.',
    ],
    late: [
      '심야 열람실은 패딩이 이불이죠. 새벽 감성 제대로네요.',
      '이 시간까지 안암 거리 돌아다니면 왠지 야식 유혹을 못 이겨요.',
    ],
  },
  professor: {
    morning: [
      '아침부터 일찍 나왔군. 1교시 출석 부르기 전에 강의실로 들어가게.',
      '아침 산책하며 논문 아이디어를 정리하는 중일세. 반갑네.',
    ],
    lunch: [
      '점심시간이네. 자네도 식사 거르지 말고 든든히 챙겨 먹게.',
      '교수회관 가는 길일세. 오후 세미나 자료는 다 읽어 왔겠지?',
    ],
    afternoon: [
      '오후 연구실 상담 시간일세. 전공 공부하다 막히는 거라도 있나?',
      '오후 햇살이 캠퍼스 석조 건물에 비치니 참 보기 좋구먼.',
    ],
    late: [
      '심야까지 연구실 불이 안 꺼지네… 자네도 무리하지 말고 일찍 귀가하게.',
      '이 늦은 밤에 아직 캠퍼스에 있다니, 열정인가 마감이 급한 건가?',
    ],
  },
  guard: {
    morning: [
      '좋은 아침입니다! 등교 차량 많으니 횡단보도 꼭 확인하세요.',
      '아침 순찰 도는 중입니다. 오늘도 안전하고 활기찬 하루 되세요!',
    ],
    lunch: [
      '점심시간엔 보행자가 확 몰려서 교차로 신경을 바짝 써야 합니다.',
      '식사하셨어요? 이 시간엔 배달 오토바이도 많으니 조심하세요.',
    ],
    afternoon: [
      '오후 캠퍼스 순찰 중입니다. 건물 안팎으로 이상 무!',
      '오후에도 캠퍼스 질서 유지는 제 몫이죠. 불편한 점 있으면 말해요.',
    ],
    late: [
      '심야 야간 순찰 중입니다. 늦은 시간엔 밝은 길로 다니세요.',
      '밤이 깊었네요. 열람실 야간 출입증 잘 챙기셨죠?',
    ],
  },
  doctor: {
    morning: [
      '아침 회진 마치고 잠깐 숨 돌리는 중이에요. 컨디션은 괜찮으세요?',
      '아침부터 응급실과 외래가 바쁘네요. 학생도 건강 잘 챙기세요.',
    ],
    lunch: [
      '점심 15분 만에 먹고 다시 들어갑니다. 학생은 천천히 꼭꼭 씹어 드세요.',
      '병원 구내식당 가는 길이에요. 수분 섭취 자주 하는 거 잊지 마시고요.',
    ],
    afternoon: [
      '오후 외래 진료가 꽉 차 있네요. 피로 누적되면 바로 쉬셔야 합니다.',
      '안암병원 아트리움 키오스크에서 건강 상태도 한 번 체크해 보세요.',
    ],
    late: [
      '심야 당직 중입니다. 밤샘 공부도 좋지만 수면 부족이 제일 위험해요.',
      '늦은 밤 병원 구역은 조용해야 환자분들이 편히 쉽니다.',
    ],
  },
  nurse: {
    morning: [
      '아침 교대 근무 시작했어요! 오늘도 건강한 하루 보내세요.',
      '아침 공기가 차네요. 환절기 감기 조심하세요!',
    ],
    lunch: [
      '점심 교대 시간이에요. 고대약국 비타민 챙겨 먹는 학생들 많더라고요.',
      '잠깐 커피 한 잔 사러 나왔어요. 밥은 꼭 챙겨 드세요!',
    ],
    afternoon: [
      '오후 병동이 한숨 돌렸네요. 무리해서 뛰어다니다 다치지 마세요!',
      '병원 앞 구역에서는 경적이나 소음 조심해 주시면 정말 감사해요.',
    ],
    late: [
      '야간 나이트 근무 중이에요. 늦게까지 깨어 계시네요, 조심히 들어가세요.',
      '심야에 다치면 바로 안암병원으로 오세요. 늘 열려 있답니다.',
    ],
  },
  shopkeeper: {
    morning: [
      '아침 오픈 준비 끝냈어요! 고대생들 등굣길에 힘 나게 맛있는 거 준비했지.',
      '일찍부터 부지런하네요! 오늘 첫 손님으로 들러 주시면 기분 좋겠어요.',
    ],
    lunch: [
      '점심 러시 시작이다! 주문 밀리기 전에 얼른 들어와서 한 끼 해요!',
      '점심시간엔 안암 상권이 제일 활기차죠. 단골 스탬프도 꼭 챙기세요!',
    ],
    afternoon: [
      '오후엔 잠깐 한가해서 커피 향이 골목까지 퍼지네요. 쉬었다 가요!',
      '공강 시간 출출할 때 들르기 딱 좋죠. 세 번 오시면 단골 20% 할인!',
    ],
    late: [
      '심야 야식 손님 기다리는 중이에요. 밤에 먹는 게 제일 맛있는 법이지!',
      '늦은 밤까지 고생 많아요. 따뜻한 거 하나 챙겨 가세요.',
    ],
  },
  rider: {
    morning: [
      '아침 모닝커피 배달 스타트! 안암 언덕길은 스쿠터가 답이죠.',
      '아침부터 기숙사 커피 콜이 쏟아지네요. 안전운전해야지!',
    ],
    lunch: [
      '점심 피크타임이라 신호 하나도 아까워요! 참살이길 맛집 콜 폭주 중!',
      '점심 배달 3건 묶어 뛰는 중입니다. 안암 골목길은 눈 감고도 알죠.',
    ],
    afternoon: [
      '오후엔 카페 디저트랑 분식 배달이 딱 많아요. 법후까지 한 바퀴 도는 중!',
      '잠깐 신호 대기하며 숨 돌리는 중이에요. 오늘 바람 시원하네요.',
    ],
    late: [
      '심야 야식 타임이 진짜 본 게임이죠! 중도·기숙사 치킨 배달 풀가동!',
      '밤길은 시야가 좁아서 조심조심 달립니다. 야식 시킬 일 있으면 불러요!',
    ],
  },
};

const WEATHER_REMARKS: Readonly<Record<'rain' | 'cloudy' | 'clear', Readonly<Record<Role, string>>>> = {
  rain: {
    student_m: '비 와서 운동화 다 젖었어요… 우산 쓰기 귀찮은데.',
    student_f: '비가 꽤 내리네요! 빗길에 미끄러지지 않게 조심해요.',
    student_padding: '비 오는 날엔 역시 막걸리랑 파전인데 수업이 있네요.',
    professor: '비가 내리니 캠퍼스 화강암 바닥이 미끄럽군. 발걸음 조심하게.',
    guard: '비 오는 날엔 차량 제동거리가 길어집니다. 도로 각별히 주의하세요!',
    doctor: '빗길 낙상 환자가 늘기 쉬운 날씨예요. 천천히 걸으세요.',
    nurse: '비가 와서 쌀쌀하네요. 젖은 옷 오래 입지 마세요!',
    shopkeeper: '비 오는 날엔 따뜻한 국물이나 갓 구운 빵이 딱 잘 나가요.',
    rider: '빗길이라 브레이크 살살 잡으며 배달 중이에요. 젖은 아스팔트 조심!',
  },
  cloudy: {
    student_m: '구름이 잔뜩 껴서 낮잠 자기 딱 좋은 날씨네요.',
    student_f: '흐린 날엔 카페 창가 자리가 최고죠.',
    student_padding: '비 올랑 말랑 흐리네요. 우산 챙겨 나오길 잘했어.',
    professor: '선선하고 흐린 날씨가 책 읽기엔 제격이지.',
    guard: '흐린 날엔 해가 빨리 저무니 야간 시야 조심하세요.',
    doctor: '기압이 내려가면 두통 오는 분들 많으니 스트레칭 자주 하세요.',
    nurse: '흐려도 자외선은 있으니 컨디션 관리 잘하세요.',
    shopkeeper: '흐린 날엔 달달한 와플이나 커피 찾는 손님이 많더라고요.',
    rider: '햇빛 안 눈부셔서 운전하기엔 흐린 날이 제일 편해요.',
  },
  clear: {
    student_m: '날씨 맑아서 중앙광장 잔디에 눕고 싶네요.',
    student_f: '하늘이 맑아서 캠퍼스 사진 찍기 딱 좋아요!',
    student_padding: '맑은 날엔 산책만 해도 기분이 확 풀리죠.',
    professor: '쾌청한 날씨로군. 강의실에만 있기 아까운 날일세.',
    guard: '날씨 맑고 시야도 좋아서 순찰 돌기 딱 좋네요.',
    doctor: '햇볕 쬐며 15분만 걸어도 피로 회복에 큰 도움이 됩니다.',
    nurse: '햇살이 따뜻해서 산책하기 정말 좋네요.',
    shopkeeper: '날씨 좋아서 테라스랑 골목 손님이 북적북적하네요!',
    rider: '노면 마르고 맑아서 배달 컨디션 최상입니다!',
  },
};

const ZONE_FLAVOR: Readonly<Record<CampusZone, string>> = {
  main_campus: '본캠 석조 건물 사이를 걷다 보면 늘 활기가 느껴지죠.',
  science: '이공계 하나스퀘어·과학도서관 라인은 진짜 미래 도시 같지 않아요?',
  chamsari: '참살이길은 없는 게 없죠. 코인노래방부터 분식·와플·편의점까지!',
  beophu: '법후 골목은 조용하고 아지트 같은 카페랑 백반집이 숨어 있어서 좋아요.',
  hospital: '안암병원 쪽은 메디컴플렉스랑 약국거리가 바로 이어져 있어 든든하죠.',
};

const ROLE_TIPS: Readonly<Record<Role, readonly string[]>> = {
  student_m: [
    '꿀팁 하나! 하나스퀘어 지하 피아노 라운지에서 연주하면 주변 사람들이 다 박수 쳐줘요.',
    '중앙도서관이나 정경관 전공 서가 읽어 보면 은근 웃긴 학과 팁이랑 집중 버프가 붙어요.',
    '참살이길 닥터브이 코인노래방 500원 넣고 한 곡 부르면 스트레스가 싹 날아가요!',
  ],
  student_f: [
    '안암책빵 창가에서 오늘의 책 한 구절 읽고 갓 구운 빵 먹으면 완벽한 힐링이에요.',
    '법후 골목 카페 법후 세 번만 가면 단골 돼서 20% 할인해 주신대요!',
    '캠퍼스 고양이 버찌 자주 쓰다듬어 주면 친밀도 올라서 졸졸 따라다녀요.',
  ],
  student_padding: [
    '법후식당 백반 세 번 먹으면 이모님이 단골 20% 할인 챙겨 주세요. 가성비 최강!',
    '과학도서관이나 SK미래관 서가 둘러보면 전공 밈 지식 카드가 쏠쏠해요.',
    '하나스퀘어 피아노 하루 첫 연주는 공연비 팁도 나와서 짭짤하더라고요.',
  ],
  professor: [
    '도서관과 정경관, SK미래관 서가에 들러 전공 서적을 읽어 보게. 집중력이 확 올라갈 걸세.',
    '학점 100점을 채우면 졸업 요건이 열리네. 실내 활동과 캠퍼스 미션을 고루 챙기게나.',
    '안암책빵에서 하루 한 문장 읽는 습관은 어떤 강의보다 오래 남는다네.',
  ],
  guard: [
    '병원 앞 고대약국에서 피로회복제를 사면 60초 동안 보호막이 생겨서 아주 든든합니다.',
    '학사경고가 쌓이면 캠퍼스 순찰대 눈에 띄기 쉬우니 병원 앞 정숙 구역에서 특히 조심하세요.',
    '안암 상권 가게들을 3회 이상 이용하면 단골 스탬프로 20% 할인 혜택을 받을 수 있어요.',
  ],
  doctor: [
    '메디컴플렉스 아트리움 접수 키오스크에서 언제든 건강 상태를 점검할 수 있어요.',
    '건너편 고대약국 피로회복제·비타민은 체력·스태미나 완충에 60초 보호막까지 붙습니다.',
    '과로할 땐 법후 카페나 도서관 라운지 테이블에 잠시 앉아 쉬는 게 최고예요.',
  ],
  nurse: [
    '안암병원 로비 키오스크에서 건강검진 체크 한 번 받아 보세요. 금방 끝나요!',
    '고대약국 3번 들르면 약사 선생님이 단골 20% 할인도 챙겨 주신대요.',
    '응급실 앞과 병원 구역에서는 소음이나 경적을 줄여 주시면 환자분들이 편안해해요.',
  ],
  shopkeeper: [
    '안암 상권 가게는 어디든 3번만 들르면 단골 승급! 바로 20% 할인이 들어갑니다.',
    '법후 카페·법후식당·안암책빵·코노·고대약국·참살이 상가 다 스탬프가 따로 쌓여요!',
    '와플앨리랑 팡이네분식, CU 고대점도 안으로 들어가면 바로 주문할 수 있어요.',
  ],
  rider: [
    '지름길 팁! 참살이길에서 코인노래방·분식·와플이 다 걸어서 1분 거리예요.',
    '법후식당 백반 먹고 나오면 힘도 세지고 넘어짐 방어까지 생겨서 배달할 때 최고죠.',
    '하나스퀘어에서 지하 통로 타면 과학도서관까지 비 한 방울 안 맞고 이동해요!',
  ],
};

/** Generate context-aware Korean opening greeting for 1:1 NPC talk. */
export function buildGreeting(ctx: DialogueContext, rng: () => number): string {
  // 1. Recent nearby incident takes top priority for realism.
  if (ctx.recentIncident) {
    switch (ctx.role) {
      case 'guard':
        return '방금 근처에서 큰 소동이 있었어요! 다친 곳은 없으세요? 주변 조심하세요!';
      case 'doctor':
      case 'nurse':
        return '방금 사고 소리 들리던데 괜찮으세요? 다치셨으면 바로 안암병원으로 오세요!';
      case 'professor':
        return '방금 바깥이 소란스럽던데 무슨 일인가? 캠퍼스 안에서는 안전이 최우선일세.';
      case 'rider':
        return '와 방금 깜짝 놀랐네요! 도로 상황 살벌하네, 서로 조심해서 다녀요!';
      default:
        return '어머, 방금 근처에서 난리 나지 않았어요?! 진짜 깜짝 놀랐어요, 괜찮으세요?';
    }
  }

  // 2. Academic warning state (학사경고) shapes reactions cleanly.
  if (ctx.warningLevel > 0) {
    switch (ctx.role) {
      case 'guard':
        return `잠깐, 지금 학사경고 ${ctx.warningLevel}단계시네요! 소동 일으키지 말고 조용히 행동하세요.`;
      case 'professor':
        return `자네, 학사경고 ${ctx.warningLevel}단계라는 소문이 들리던데… 학사 상담실 가기 전에 정신 차리게!`;
      case 'doctor':
      case 'nurse':
        return `학사경고 ${ctx.warningLevel}단계라 많이 긴장되시겠어요. 뛰다 다치지 않게 숨 고르세요.`;
      default:
        return `어… 지금 학사경고 ${ctx.warningLevel}단계 아니세요?! 경비 아저씨들 눈 피해서 조심하세요!`;
    }
  }

  const base = pickDet(ROLE_TIME_GREETINGS[ctx.role][ctx.timeBand], rng);
  const weatherNote = ctx.weather === 'rain' ? ` ${WEATHER_REMARKS.rain[ctx.role]}` : '';
  const affinityPrefix =
    ctx.affinity >= 4
      ? '오, 자주 뵙는 반가운 얼굴이네요! '
      : ctx.affinity >= 2
        ? '어, 또 만났네요! '
        : '';

  // Occasional academic credits remark for campus roles when clear/cloudy.
  let academicNote = '';
  if (!weatherNote && (ctx.role === 'professor' || ctx.role.startsWith('student'))) {
    if (ctx.credits >= 80) {
      academicNote = ctx.role === 'professor'
        ? ` 벌써 ${ctx.credits}학점이라니 졸업이 코앞이군.`
        : ` 우와 ${ctx.credits}학점 고학번 포스 장난 아니에요!`;
    } else if (ctx.credits === 0 && ctx.timeBand === 'morning') {
      academicNote = ctx.role === 'professor'
        ? ' 새 학기 첫걸음부터 성실하게 시작해 보게.'
        : ' 새내기 바이브 가득하시네요!';
    }
  }

  return `${affinityPrefix}${base}${weatherNote || academicNote}`;
}

/** Choice [1]: 인사하기 / 안부 묻기 — role-specific tip, campus rumor, or hidden spot hint. */
export function buildGreetReply(ctx: DialogueContext, rng: () => number): string {
  const tip = pickDet(ROLE_TIPS[ctx.role], rng);
  const zoneNote = ZONE_FLAVOR[ctx.zone];
  if (ctx.affinity >= 4) {
    return `우리 사이엔 특별히 알려 드릴게요! ${tip}`;
  }
  if (ctx.weather === 'rain') {
    return `${WEATHER_REMARKS.rain[ctx.role]} 참, ${tip}`;
  }
  return `${zoneNote} ${tip}`;
}

/** Choice [2]: 길/소문 묻기 — guides player to nearest mission/shop/indoor spot with direction & distance. */
export function buildDirectionReply(
  ctx: DialogueContext,
  hints: readonly NearbyLandmarkHint[],
  rng: () => number,
): string {
  const zoneName = zoneLabelOf(ctx.zone);
  if (hints.length === 0) {
    return `여긴 ${zoneName}이에요. 근처 골목과 건물 안쪽을 천천히 둘러보시면 재미있는 스팟이 많답니다.`;
  }
  const primary = hints[0]!;
  const secondary = hints[1];
  const kindTag = (k: NearbyLandmarkHint['kind']): string =>
    k === 'mission' ? '할 일' : k === 'shop' ? '상점' : '실내 공간';

  const lead =
    ctx.role === 'rider'
      ? `지리는 저한테 맡기세요! 여기서 ${primary.direction} 약 ${primary.distanceM}m에 '${primary.label}'(${kindTag(primary.kind)})이 있어요.`
      : ctx.role === 'professor'
        ? `이 근방(${zoneName})이라면 ${primary.direction} ${primary.distanceM}m쯤에 '${primary.label}'이 있네.`
        : `지금 ${zoneName} 기준 ${primary.direction} 약 ${primary.distanceM}m 가면 '${primary.label}'(${kindTag(primary.kind)})이 바로 나와요!`;

  if (!secondary) return lead;
  const tailOptions = [
    `조금 더 가면 ${secondary.direction} ${secondary.distanceM}m 쪽 '${secondary.label}'도 들러 볼 만해요.`,
    `시간 되면 ${secondary.direction} ${secondary.distanceM}m의 '${secondary.label}' 소문도 좋더라고요.`,
  ] as const;
  return `${lead} ${pickDet(tailOptions, rng)}`;
}

/** Choice [3]: 커피/간식 건네기 — gratitude dialogue + bubble text. */
export function buildGiftReply(
  ctx: DialogueContext,
  nextAffinity: number,
  rewardSummary: string,
): { reply: string; bubble: string } {
  const maxTag = nextAffinity >= 5 ? ' 이제 완전 절친이네요!' : '';
  switch (ctx.role) {
    case 'professor':
      return {
        reply: `허허, 자네가 커피를 다 사 오다니 기특하군!${maxTag} (${rewardSummary})`,
        bubble: '고맙네! 커피 향이 참 좋군 ☕',
      };
    case 'guard':
      return {
        reply: `아이고, 순찰 중에 딱 마시고 싶었는데 정말 고마워요!${maxTag} (${rewardSummary})`,
        bubble: '고마워요! 힘내서 순찰 돌게요 ☕',
      };
    case 'doctor':
    case 'nurse':
      return {
        reply: `와, 근무 중에 카페인 수혈 최고예요! 정말 감사합니다.${maxTag} (${rewardSummary})`,
        bubble: '감사합니다! 큰 힘 되네요 💚',
      };
    case 'shopkeeper':
      return {
        reply: `어머, 손님이 오히려 간식을 챙겨 주네! 정이 넘쳐요.${maxTag} (${rewardSummary})`,
        bubble: '너무 고마워요! 복 받을 거예요 😊',
      };
    case 'rider':
      return {
        reply: `이야~ 배달 뛰다 이런 호사를 다 누리네요! 최고입니다!${maxTag} (${rewardSummary})`,
        bubble: '감사합니다! 안전운전할게요 🛵',
      };
    default:
      return {
        reply: `헐 진짜 저 주시는 거예요?! 감동이에요, 덕분에 살아났어요!${maxTag} (${rewardSummary})`,
        bubble: '우와 감사해요!! 최고예요 ☕✨',
      };
  }
}
