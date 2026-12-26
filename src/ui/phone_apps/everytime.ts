import { ARCHETYPES, type ArchetypeKey } from '../../contracts/archetypes.ts';
import type { EntityId } from '../../contracts/entity.ts';
import type { GameEvents } from '../../contracts/events.ts';
import type { Services } from '../../contracts/loop.ts';
import type { Vec3 } from '../../contracts/math.ts';
import type { BuildingInfo } from '../../contracts/world.ts';
import { onCue } from '../../audio/cues.ts';
import { clock, streetName } from '../format.ts';
import { CAMPUS_TEMPLATES, CAMPUS_V3_TOPICS, CAMPUS_V4_TOPICS, CAMPUS_V5_TOPICS, CampusLife } from './everytime_campus.ts';
import type { CampusCue, CampusPost, CampusTopic } from './everytime_campus.ts';

export type BoardCategory = '자유게시판' | '실시간 제보' | '캠퍼스 목격' | '교통·생활';

export type FeedTopic =
  | CampusTopic
  | 'crash'
  | 'hydrant'
  | 'piano'
  | 'crime_property'
  | 'crime_assault'
  | 'crime_traffic'
  | 'crime_theft'
  | 'crime_noise'
  | 'crime_trespass'
  | 'money_big'
  | 'money_eat'
  | 'money_squirrel'
  | 'anamcar'
  | 'mission_done'
  | 'mission_fail'
  | 'mission_start'
  | 'player_downed'
  | 'npc_downed'
  | 'warning_up'
  | 'warning_clear'
  | 'megaphone'
  | 'tiger';

export interface FeedComment {
  id: number;
  who: string;
  text: string;
  at: string;
  mine?: boolean;
}

export interface FeedPost {
  id: number;
  topic: FeedTopic;
  board: BoardCategory;
  place: string;
  title: string;
  body: string;
  at: string;
  likes: number;
  liked: boolean;
  comments: FeedComment[];
  read: boolean;
}

interface Template {
  board: BoardCategory;
  cooldownS: number;
  posts: readonly (readonly [title: string, body: string])[];
  comments: readonly string[];
}

interface PendingPost {
  topic: FeedTopic;
  dedupeKey: string;
  place: string;
  vars: Record<string, string | number>;
  deliverAt: number;
  /** Words chosen beforehand, with the comments that belong to them. Without it the templates take turns. */
  script?: CampusPost;
}

interface GrowingPost {
  post: FeedPost;
  rng: () => number;
  pendingComments: string[];
  nextCommentInS: number;
  remainingLikes: number;
  nextLikeInS: number;
}

const MAX_POSTS = 50;
const MIN_DELAY_S = 2.0;
const MAX_DELAY_S = 5.0;
/** The feed notices a deed up to LOOK_EVERY_S late. With this delay the post still arrives 2 to 5 seconds after it. */
const CAMPUS_MAX_DELAY_S = 3.4;
/** Posts that were written before the player opened the app, and the game minutes between them. */
const BACKLOG = 3;
const BACKLOG_STEP_MIN = 9;

export const FEED_TEMPLATES: Readonly<Record<FeedTopic, Template>> = {
  crash: {
    board: '실시간 제보',
    cooldownS: 22,
    posts: [
      ['방금 {place}에서 쿵 소리 났는데 차 사고임?', '지나가다 깜짝 놀람. 범퍼 멀쩡한가 모르겠네 다들 조심하세요'],
      ['{place} 쪽에서 급브레이크랑 충돌음 들림', '주차 연습인가 했는데 속도가 꽤 빨랐음. 근처 걷는 분들 조심'],
      ['{place} 방금 차 부딪히는 거 직관함', '안암 언덕길이라 미끄러진 듯. 사람 안 다쳤으면 다행인데'],
    ],
    comments: [
      '나도 방금 소리 들음 창문 흔들림',
      '거기 원래 코너 좁아서 자주 긁힘',
      '안암카 긴급수리 부르셔야 할 듯',
      '사람만 안 다쳤으면 됐다 진짜',
      '면허 재수강 시급해 보이던데',
    ],
  },
  hydrant: {
    board: '실시간 제보',
    cooldownS: 25,
    posts: [
      ['{place} 소화전 터져서 물기둥 솟는 중ㅋㅋ', '여름 워터파크 미리 개장했네. 지나가다 신발 다 젖음'],
      ['방금 {place} 소화전 누가 치고 감', '물줄기 5m는 올라가는 듯. 우산 없는 분들 돌아가세요'],
      ['{place} 앞 분수대 신설됨 (소화전임)', '무료 세차장 열렸습니다. 바지 젖기 싫으면 건너편 인도로'],
    ],
    comments: [
      '사진 찍으러 지금 나감',
      '물줄기 소리 여기까지 들린다',
      '시설팀 출동하시겠네 고생하신다',
      '나 방금 그 옆 지나가다 샤워함',
      '오늘 비 안 온다더니 소화전 비네',
    ],
  },
  piano: {
    board: '캠퍼스 목격',
    cooldownS: 20,
    posts: [
      ['{place} 피아노 지금 누가 치는 거임? 개잘침', '공부하다가 잠깐 넋 놓고 들었음. 라운지 분위기 갑자기 카페 됨'],
      ['방금 {place} 피아노 연주 들은 사람?', '지나가던 사람들 다 멈춰서 박수 침. 음대 복전하시나'],
      ['{place} B1 피아노 실시간 연주 중', '과제 스트레스 잠깐 내려놓고 힐링함. 앵콜 부탁드립니다'],
    ],
    comments: [
      '나도 지금 앞자리에서 듣는 중',
      '선곡 센스 미쳤다 진짜',
      '공연비라도 드리고 싶은 실력임',
      '도서관 대신 여기 올걸 그랬네',
      '손가락 안 아프신가 ㄷㄷ',
    ],
  },
  crime_property: {
    board: '실시간 제보',
    cooldownS: 20,
    posts: [
      ['{place} 가로등이랑 시설물 파손된 거 봄?', '방금 무슨 일 있었는지 주변에 파편 좀 떨어져 있음'],
      ['{place} 길가 소품들 다 쓰러져 있네', '누가 세게 박고 간 듯. 학생지원팀 곧 나올 분위기'],
    ],
    comments: [
      '어쩐지 아까 쇳소리 나더라',
      '거기 밤에 어두우면 위험한데',
      '지나갈 때 발밑 조심해야겠다',
      '학교 기물은 소중히 다룹시다',
    ],
  },
  crime_assault: {
    board: '실시간 제보',
    cooldownS: 24,
    posts: [
      ['{place}에서 방금 소란 났음', '누가 부딪히고 넘어져서 주변 사람들 다 몰림'],
      ['지금 {place} 쪽 분위기 좀 험악함', '몸싸움인지 사고인지 신고 들어간 것 같음. 피해 가세요'],
    ],
    comments: [
      '시험 기간이라 다들 예민한가',
      '학생지원팀 벌써 뛰어오시던데',
      '다친 분 없으시면 좋겠다',
      '요즘 캠퍼스 왜 이렇게 스펙터클함',
    ],
  },
  crime_traffic: {
    board: '교통·생활',
    cooldownS: 22,
    posts: [
      ['{place} 과속 차량 지나감 다들 조심', '횡단보도 앞인데도 속도를 안 줄이네'],
      ['방금 {place} 역주행 비슷한 차 봤음', '안암 일방통행 헷갈리기 쉬운데 진짜 아찔했다'],
    ],
    comments: [
      '단속 카메라 찍혔을 듯',
      '9시 수업 늦었나 보네',
      '그래도 보행자 우선이지',
      '정문 앞은 진짜 천천히 다녀야 함',
    ],
  },
  crime_theft: {
    board: '실시간 제보',
    cooldownS: 26,
    posts: [
      ['{place} 주차돼 있던 차 누가 타고 그냥 감', '차주분 방금 뛰어나오시는 거 봤는데 진짜 당황스러우실 듯'],
      ['방금 {place}에서 남의 차 문 열고 출발하는 거 봄', '안암카 호출 앱 놔두고 왜 남의 차를 타냐고'],
    ],
    comments: [
      '실화냐 이거 신고 바로 들어갔겠다',
      '차주분 멘탈 괜찮으신가',
      '학사경고 각인데 저건',
      '안암카 쓰면 몇 천 원이면 되는데',
    ],
  },
  crime_noise: {
    board: '자유게시판',
    cooldownS: 28,
    posts: [
      ['{place} 쪽 왜 이렇게 시끄러움?', '강의실 창문 닫아도 다 들림. 행사라도 하나'],
      ['{place} 소음 신고 들어간 듯', '도서관 근처에서는 좀만 조용히 해 줍시다'],
    ],
    comments: [
      '공부하다 집중 다 깨짐',
      '조교님 내려오시는 거 봤음',
      '낮잠 자다 강제 기상',
    ],
  },
  crime_trespass: {
    board: '캠퍼스 목격',
    cooldownS: 28,
    posts: [
      ['{place} 출입 제한 구역에 누가 들어간 듯', '경보 울리고 관계자분 뛰어가는 거 봤음'],
      ['{place} 지금 통제 중인가요?', '들어가려다 제지당하는 사람 봄'],
    ],
    comments: [
      '거기 원래 학생증 찍어야 됨',
      '길 잘못 든 건가',
      '학사경고 올라갈 텐데',
    ],
  },
  money_big: {
    board: '자유게시판',
    cooldownS: 24,
    posts: [
      ['{place}에서 알바비 크게 꽂힌 분 부럽다', '방금 +{amount}원 정산 받는 거 옆에서 봄. 오늘 저녁은 고기 각'],
      ['안암에 고수익 알바 뭐 있음?', '{place} 쪽에서 한 번에 {amount}원 버는 사람 목격함'],
    ],
    comments: [
      '나도 그 알바 자리 좀 알려 줘',
      '오늘 참살이길 치킨 쏘시는 거임?',
      '내 잔고 보고 눈물 남',
      '부지런한 사람이 돈 버네',
    ],
  },
  money_eat: {
    board: '자유게시판',
    cooldownS: 30,
    posts: [
      ['{place} 맛집 냄새 때문에 수업 집중 안 됨', '방금 식사 마치고 나오신 분 표정이 너무 행복해 보였음'],
      ['{place} 쪽에서 든든하게 먹고 나오는 사람 봄', '공강인데 나도 밥부터 먹으러 가야겠다'],
    ],
    comments: [
      '메뉴 뭐였는지 공유 좀',
      '안암은 역시 밥심이지',
      '혼밥하기 괜찮음?',
    ],
  },
  money_squirrel: {
    board: '캠퍼스 목격',
    cooldownS: 30,
    posts: [
      ['{place} 청설모한테 용돈 털린 사람 실존함', '동전 물고 나무 위로 튀는데 속도가 장난 아님'],
      ['다람쥐 동상 근처 청설모 조심하세요', '방금 누군가 주머니 털리는 거 직관함'],
    ],
    comments: [
      '청설모 조직화됐네',
      '도토리 대신 현금 받나 봄',
      '나도 어제 당할 뻔함',
    ],
  },
  anamcar: {
    board: '교통·생활',
    cooldownS: 25,
    posts: [
      ['안암카 호출 개빠르네 {place} 바로 앞 도착함', '방금 {label} 도로변에 딱 세워지는 거 봄. 지각 방지 꿀템인 듯'],
      ['{place}에 방금 안암카 {label} 배차됨', '언덕 걸어 올라가기 귀찮을 때 저거 부르면 편하겠다'],
    ],
    comments: [
      '가격도 생각보다 착하더라',
      '킥보드랑 스쿠터 둘 다 잘 잡힘?',
      '수리 호출도 된다던데 써 봐야지',
      '이공캠 갈 때 필수 앱',
    ],
  },
  mission_done: {
    board: '캠퍼스 목격',
    cooldownS: 15,
    posts: [
      ['방금 ‘{label}’ 클리어한 학우 나옴', '{place} 쪽에서 다들 박수 치더라. 공략 좀 공유해 주세요'],
      ['‘{label}’ 진짜 해낸 사람이 있네', '난이도 빡세던데 오늘 안암 레전드 갱신'],
    ],
    comments: [
      '축하축하 학점 잘 챙기시길',
      '나도 오늘 도전해 본다',
      '체력이 대체 어떻게 되시는 거임',
      '역시 고대생은 다 해낸다',
    ],
  },
  mission_fail: {
    board: '자유게시판',
    cooldownS: 20,
    posts: [
      ['‘{label}’ 아깝게 실패하신 분 힘내세요', '{place}에서 고개 숙이고 돌아서는 뒷모습이 남 일 같지 않음'],
      ['‘{label}’ 이거 원래 이렇게 어려움?', '방금 도전하던 분 막판에 놓친 것 같음'],
    ],
    comments: [
      '다음 판은 무조건 성공함',
      '재도전이 국룰이지',
      '실패도 추억임 밥 먹고 다시 합시다',
    ],
  },
  mission_start: {
    board: '캠퍼스 목격',
    cooldownS: 35,
    posts: [
      ['{place}에서 누가 갑자기 전력 질주 시작함', '‘{label}’ 시작하신 듯. 파이팅입니다'],
      ['지금 {place} 쪽에 새 활동 뛰는 사람 있음', '눈빛 보니까 오늘 기록 세우실 기세'],
    ],
    comments: [
      '무사 완주 기원',
      '길 비켜 드려야겠다',
      '응원합니다 선배님',
    ],
  },
  player_downed: {
    board: '실시간 제보',
    cooldownS: 20,
    posts: [
      ['{place}에서 학생 한 분 크게 넘어지심', '주변에서 바로 부축하고 안암병원 쪽으로 연락한 듯. 크게 안 다치셨길'],
      ['방금 {place}에서 쓰러진 분 봤는데 괜찮으신가', '응급실 가까워서 다행이긴 한데 다들 무리하지 마세요'],
    ],
    comments: [
      '안암병원 가까워서 다행이다',
      '과제보다 몸이 우선임',
      '쾌차하시길 진심으로 빕니다',
    ],
  },
  npc_downed: {
    board: '실시간 제보',
    cooldownS: 25,
    posts: [
      ['{place} 길 한복판에 사람 넘어져 있음', '누가 치고 간 건지 부딪힌 건지 주변 웅성웅성함'],
      ['{place} 지나가다 깜짝 놀람', '바닥에 뻗어 계시다가 잠시 뒤 일어나시긴 함'],
    ],
    comments: [
      '괜찮으신가 보네 다행',
      '인도에서는 천천히 다닙시다',
      '학생지원팀 벌써 출동함',
    ],
  },
  warning_up: {
    board: '실시간 제보',
    cooldownS: 18,
    posts: [
      ['지금 {place} 학사경고 {level}단계 떴다는데 실화임?', '조교님이랑 순찰 카트 다 그쪽으로 몰리는 중'],
      ['{place} 쪽 학사경고 {level}단계 추격전 벌어짐', '수업 끝나고 나오다 영화 촬영하는 줄 알았네'],
    ],
    comments: [
      '오늘 졸업 멀어지는 소리 들린다',
      '골목으로 빠져야 따돌림',
      '구경하다 수업 지각할 뻔',
      '조교님 달리기 속도 실화냐',
    ],
  },
  warning_clear: {
    board: '자유게시판',
    cooldownS: 25,
    posts: [
      ['아까 {place}에서 쫓기던 분 결국 따돌림', '추격 해제되고 태연하게 걷는 거 봤음. 전설이다'],
      ['학사경고 추격 풀린 거 실화냐', '그 포위망을 뚫고 빠져나가네'],
    ],
    comments: [
      '도주학 개론 A+',
      '비결 좀 공유해 주세요',
      '이제 조용히 수업 들으러 가시길',
    ],
  },
  megaphone: {
    board: '자유게시판',
    cooldownS: 28,
    posts: [
      ['{place}에서 확성기 울린 사람 누구임ㅋㅋ', '주변 비둘기랑 행인들 단체로 깜짝 놀람'],
      ['방금 {place} 확성기 소리 여기까지 다 들림', '응원단 연습인가 했는데 혼자 외치고 계셨음'],
    ],
    comments: [
      '성량 하나는 인정한다',
      '졸음 확 깼네 감사합니다',
      '동아리 홍보인가 봄',
    ],
  },
  tiger: {
    board: '캠퍼스 목격',
    cooldownS: 30,
    posts: [
      ['{place}에 진짜 호랑이 타고 지나가는 사람 봄', '고대 상징 동물이 교통수단이 될 줄은 몰랐다'],
      ['방금 {place} 호랑이 출몰함 (사람 타고 있음)', '헬멧 안 쓰셨던데 규정집에 호랑이 항목이 있긴 한가'],
    ],
    comments: [
      '9시 수업 지각 방지 최강 탈것',
      '승차감 후기 좀 올려 줘',
      '나도 한 번만 태워 주세요',
    ],
  },
  ...CAMPUS_TEMPLATES,
};
// Looked up like every other topic, but left out when the table is listed: the tests of V2 count 34 topics there.
for (const topic of [...CAMPUS_V3_TOPICS, ...CAMPUS_V4_TOPICS, ...CAMPUS_V5_TOPICS]) Object.defineProperty(FEED_TEMPLATES, topic, { enumerable: false });

const fillTemplate = (text: string, vars: Record<string, string | number>): string =>
  text.replace(/\{(\w+)\}/g, (_m, key: string) => String(vars[key] ?? ''));

/** Resolves a human-friendly Korea Univ / Anam place label for any world coordinate. */
export function resolvePlaceName(s: Services, at?: Vec3): string {
  const pos = at ?? s.entities.get(s.entities.playerId)?.position;
  if (!pos) return '안암동';

  if (s.world?.ground) {
    const g = s.world.ground(pos.x, pos.z, pos.y);
    if (g?.placeId) {
      const place = s.places?.get(g.placeId);
      if (place?.label) return place.label.replace(/^고려대학교\s*(?=\S)/, '');
    }
  }

  if (s.world?.nearestRoad) {
    const road = s.world.nearestRoad(pos.x, pos.z, { maxDistance: 26 });
    if (road?.name) return streetName(road.name);
  }

  if (s.places?.all) {
    let bestLabel: string | null = null;
    let bestDist = 42;
    for (const p of s.places.all()) {
      const d = Math.hypot(p.center.x - pos.x, p.center.z - pos.z);
      if (d < bestDist) {
        bestDist = d;
        bestLabel = p.label.replace(/^고려대학교\s*(?=\S)/, '');
      }
    }
    if (bestLabel) return bestLabel;
  }

  if (s.world?.buildingsIn) {
    const near: BuildingInfo[] = [];
    s.world.buildingsIn(pos.x, pos.z, 65, near);
    let best: string | null = null;
    let bestD = Infinity;
    for (const b of near) {
      if (!b.name || /\d동$|^\d+$/.test(b.name)) continue;
      let d = Infinity;
      for (const [rx, rz] of b.ring) d = Math.min(d, Math.hypot(rx - pos.x, rz - pos.z));
      if (d < bestD) {
        bestD = d;
        best = b.name.replace(/^고려대학교\s*(?=\S)/, '');
      }
    }
    if (best) return `${best} 앞`;
  }

  return '안암로';
}

export class EverytimeFeed {
  readonly posts: FeedPost[] = [];
  version = 0;
  onPublish: (post: FeedPost) => void = () => {};
  onChange: () => void = () => {};

  readonly #s: Services;
  #rng: () => number;
  /** A stream of its own, so that campus life leaves the order of every other post as it was. */
  #campusRng: () => number;
  /** Null where there is no saved game to follow. */
  readonly #campus: CampusLife | null;
  #seeded = false;
  #off: (() => void)[] = [];
  #pending: PendingPost[] = [];
  #growing: GrowingPost[] = [];
  #cooldownUntil = new Map<string, number>();
  #variantCursor = new Map<FeedTopic, number>();
  #recentPropCrash: { at: Vec3; timeS: number } | null = null;
  #nowS = 0;
  #nextPostId = 1;
  #nextCommentId = 1;

  constructor(s: Services) {
    this.#s = s;
    this.#rng = s.random('phone_apps.everytime');
    this.#campusRng = s.random('phone_apps.everytime.comments');
    this.#campus = s.save ? new CampusLife(s) : null;
  }

  get unreadCount(): number {
    let n = 0;
    for (const p of this.posts) if (!p.read) n++;
    return n;
  }

  get pendingCount(): number {
    return this.#pending.length;
  }

  start(): void {
    if (this.#off.length > 0) return;
    this.#campus?.start();
    const { events, entities } = this.#s;
    const isPlayer = (id: EntityId | null | undefined): boolean => id === entities.playerId;

    this.#off.push(
      events.on('vehicle.collided', (e) => {
        const me = entities.get(entities.playerId);
        const seat = me?.vehicle ?? null;
        const v = entities.get(e.vehicle);
        const nearPlayer = me ? Math.hypot(e.at.x - me.position.x, e.at.z - me.position.z) <= 28 : false;
        const involvesPlayer = seat !== null && (e.vehicle === seat || e.other === seat);
        if (!involvesPlayer && !nearPlayer) return;
        if (e.other === null && e.impulse >= 180) {
          this.#recentPropCrash = { at: { ...e.at }, timeS: this.#nowS };
        }
        const mass = v && v.archetype in ARCHETYPES ? ARCHETYPES[v.archetype as ArchetypeKey].massKg : 1200;
        if (e.impulse < 220 && e.impulse / Math.max(1, mass) < 1.5) return;
        this.enqueue('crash', { at: e.at });
      }),

      events.on('crowd.startled', (e) => {
        // Hydrant bursts emit vehicle.collided (other: null) + crowd.startled (radius: 12) at the hydrant spot.
        if (
          this.#recentPropCrash &&
          this.#nowS - this.#recentPropCrash.timeS <= 1.5 &&
          Math.abs(e.radius - 12) < 0.5 &&
          Math.hypot(e.at.x - this.#recentPropCrash.at.x, e.at.z - this.#recentPropCrash.at.z) <= 5
        ) {
          this.#recentPropCrash = null;
          // Upgrade pending crash into a hydrant report when it happened at the same spot.
          this.#pending = this.#pending.filter((p) => p.topic !== 'crash');
          this.enqueue('hydrant', { at: e.at });
          return;
        }
        const me = entities.get(entities.playerId);
        if (me && Math.hypot(e.at.x - me.position.x, e.at.z - me.position.z) <= 4 && e.radius >= 14) {
          this.enqueue('megaphone', { at: e.at });
        }
      }),

      events.on('crime.reported', (e) => {
        const map: Record<GameEvents['crime.reported']['kind'], FeedTopic> = {
          property: 'crime_property',
          assault: 'crime_assault',
          traffic: 'crime_traffic',
          theft: 'crime_theft',
          noise: 'crime_noise',
          trespass: 'crime_trespass',
        };
        this.enqueue(map[e.kind], { at: e.at });
      }),

      events.on('money.changed', (e) => {
        if (e.reason === 'piano') {
          this.enqueue('piano', {});
        } else if (e.reason === 'eat') {
          this.enqueue('money_eat', {});
        } else if (e.reason === 'tree-squirrel') {
          this.enqueue('money_squirrel', {});
        } else if (e.reason === 'anamcar') {
          // Handled with rich vehicle label via notifyAnamCar or fallback here.
          this.enqueue('anamcar', { vars: { label: '차량' } });
        } else if (e.delta >= 5000) {
          this.enqueue('money_big', { vars: { amount: e.delta.toLocaleString('ko-KR') } });
        }
      }),

      events.on('mission.changed', (e) => {
        if (e.id === 'opening') return;
        const label = this.#s.hud.result?.title ?? this.#s.hud.objective ?? e.id;
        if (e.state === 'completed') this.enqueue('mission_done', { dedupeKey: `mission_done:${e.id}`, vars: { label } });
        else if (e.state === 'failed') this.enqueue('mission_fail', { dedupeKey: `mission_fail:${e.id}`, vars: { label } });
        else if (e.state === 'active') this.enqueue('mission_start', { dedupeKey: `mission_start:${e.id}`, vars: { label } });
      }),

      events.on('entity.downed', (e) => {
        const ent = entities.get(e.id);
        if (isPlayer(e.id)) this.enqueue('player_downed', { at: ent?.position });
        else this.enqueue('npc_downed', { at: ent?.position });
      }),

      events.on('warning.changed', (e) => {
        if (e.to > e.from) this.enqueue('warning_up', { dedupeKey: `warning_up:${e.to}`, vars: { level: e.to } });
        else if (e.to === 0 && e.from > 0) this.enqueue('warning_clear', {});
      }),

      events.on('vehicle.entered', (e) => {
        if (!isPlayer(e.actor)) return;
        const v = entities.get(e.vehicle);
        if (v?.archetype === 'tiger') this.enqueue('tiger', { at: v.position });
      }),

      onCue((c) => {
        if (c === 'piano') this.enqueue('piano', {});
      }),
    );
  }

  /** Enqueue a topic post with realistic 2-5s delay and deduplication. Returns true if accepted. */
  enqueue(
    topic: FeedTopic,
    options: { at?: Vec3; place?: string; vars?: Record<string, string | number>; dedupeKey?: string; delayS?: number; script?: CampusPost } = {},
  ): boolean {
    const tmpl = FEED_TEMPLATES[topic];
    const key = options.dedupeKey ?? topic;
    const until = this.#cooldownUntil.get(key) ?? -Infinity;
    if (this.#nowS < until) return false;
    if (this.#pending.some((p) => p.dedupeKey === key)) return false;

    const place = options.place ?? resolvePlaceName(this.#s, options.at);
    const delay = options.delayS ?? (MIN_DELAY_S + this.#rng() * (MAX_DELAY_S - MIN_DELAY_S));
    this.#cooldownUntil.set(key, this.#nowS + tmpl.cooldownS);
    this.#pending.push({
      topic,
      dedupeKey: key,
      place,
      vars: { place, ...options.vars },
      deliverAt: this.#nowS + Math.max(0, delay),
      script: options.script,
    });
    if (this.#pending.length > 10) this.#pending.shift();
    return true;
  }

  /** Helper for AnamCar dispatch to surface the exact vehicle name on the feed. */
  notifyAnamCar(label: string, place: string): boolean {
    return this.enqueue('anamcar', { place, vars: { label }, dedupeKey: 'anamcar' });
  }

  /** Advances delayed post delivery, organic likes, and staggered student comments. */
  tick(dt: number): void {
    // Also refuses NaN, which would stop the clock of the feed for good.
    if (!(dt > 0)) return;
    this.#nowS += dt;
    if (this.#campus) this.#followCampus(this.#campus, dt);

    // 1. Deliver ready pending posts (at most one per tick to keep feeds paced cleanly).
    const readyIdx = this.#pending.findIndex((p) => p.deliverAt <= this.#nowS);
    if (readyIdx >= 0) {
      const [item] = this.#pending.splice(readyIdx, 1);
      this.#publish(item);
    }

    // 2. Grow likes & drip comments on recent posts.
    let changed = false;
    for (const g of this.#growing) {
      g.nextCommentInS -= dt;
      g.nextLikeInS -= dt;
      if (g.nextCommentInS <= 0 && g.pendingComments.length > 0) {
        const text = g.pendingComments.shift()!;
        const num = g.post.comments.length + 1;
        g.post.comments.push({
          id: this.#nextCommentId++,
          who: `익명${num}`,
          text,
          at: clock(this.#s.environment.clockMinutes),
        });
        g.nextCommentInS = 3.0 + g.rng() * 5.0;
        changed = true;
      }
      if (g.nextLikeInS <= 0 && g.remainingLikes > 0) {
        const add = Math.min(g.remainingLikes, 1 + Math.floor(g.rng() * 3));
        g.remainingLikes -= add;
        g.post.likes += add;
        g.nextLikeInS = 1.4 + g.rng() * 2.4;
        changed = true;
      }
    }
    if (changed) {
      this.#growing = this.#growing.filter((g) => g.pendingComments.length > 0 || g.remainingLikes > 0);
      this.version++;
      this.onChange();
    }
  }

  #followCampus(campus: CampusLife, dt: number): void {
    if (!this.#seeded && campus.live) {
      this.#seeded = true;
      const now = this.#s.environment.clockMinutes;
      // The nearest place is picked first and was written about last.
      const old = Array.from({ length: BACKLOG }, (_, i) => this.#written(campus.daily(), now - (i + 1) * BACKLOG_STEP_MIN));
      for (const post of old.reverse()) this.#insert(post);
      this.version++;
      this.onChange();
    }
    for (const cue of campus.tick(dt)) {
      this.enqueue(cue.topic, {
        place: cue.place, vars: cue.vars, dedupeKey: cue.key, script: cue.post,
        delayS: MIN_DELAY_S + this.#campusRng() * (CAMPUS_MAX_DELAY_S - MIN_DELAY_S),
      });
    }
  }

  /** A post from before the game: already read, with its likes and answers. */
  #written({ topic, post, place }: CampusCue, minutes: number): FeedPost {
    return {
      id: this.#nextPostId++, topic, board: FEED_TEMPLATES[topic].board, place: place ?? '안암동', title: post.title, body: post.body, at: clock(minutes),
      likes: 6 + Math.floor(this.#campusRng() * 30), liked: false, read: true,
      comments: post.comments.map((text, i) => ({ id: this.#nextCommentId++, who: `익명${i + 1}`, text, at: clock(minutes + 1 + i * 2) })),
    };
  }

  #insert(post: FeedPost): void {
    this.posts.unshift(post);
    if (this.posts.length > MAX_POSTS) {
      const removed = this.posts.pop()!;
      this.#growing = this.#growing.filter((g) => g.post !== removed);
    }
  }

  #publish(item: PendingPost): void {
    const tmpl = FEED_TEMPLATES[item.topic];
    const { script } = item, rng = script ? this.#campusRng : this.#rng;
    let rawTitle: string, rawBody: string;
    if (script) ({ title: rawTitle, body: rawBody } = script);
    else {
      const cursor = this.#variantCursor.get(item.topic) ?? Math.floor(rng() * tmpl.posts.length);
      [rawTitle, rawBody] = tmpl.posts[cursor % tmpl.posts.length]!;
      this.#variantCursor.set(item.topic, cursor + 1);
    }

    const vars = { place: item.place, ...item.vars };
    const pool = (script ?? tmpl).comments.map((c) => fillTemplate(c, vars));
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [pool[i], pool[j]] = [pool[j]!, pool[i]!];
    }

    const initialLikes = 1 + Math.floor(rng() * 5);
    const post: FeedPost = {
      id: this.#nextPostId++,
      topic: item.topic,
      board: tmpl.board,
      place: item.place,
      title: fillTemplate(rawTitle, vars),
      body: fillTemplate(rawBody, vars),
      at: clock(this.#s.environment.clockMinutes),
      likes: initialLikes,
      liked: false,
      comments: [],
      read: false,
    };

    this.#insert(post);
    this.#campus?.settle();

    const commentCount = Math.min(pool.length, 2 + Math.floor(rng() * 3));
    const extraLikes = 5 + Math.floor(rng() ** 1.6 * 42);
    this.#growing.push({
      post,
      rng,
      pendingComments: pool.slice(0, commentCount),
      nextCommentInS: 1.8 + rng() * 2.4,
      remainingLikes: extraLikes,
      nextLikeInS: 1.0 + rng() * 1.5,
    });

    this.version++;
    this.onPublish(post);
    this.onChange();
  }

  toggleLike(postId: number): boolean {
    const post = this.posts.find((p) => p.id === postId);
    if (!post) return false;
    post.liked = !post.liked;
    post.likes += post.liked ? 1 : -1;
    this.version++;
    this.onChange();
    return post.liked;
  }

  addUserComment(postId: number, rawText: string): FeedComment | null {
    const text = rawText.trim().slice(0, 140);
    if (!text) return null;
    const post = this.posts.find((p) => p.id === postId);
    if (!post) return null;
    const comment: FeedComment = {
      id: this.#nextCommentId++,
      who: '익명(나)',
      text,
      at: clock(this.#s.environment.clockMinutes),
      mine: true,
    };
    post.comments.push(comment);
    this.version++;
    this.onChange();
    return comment;
  }

  markAllRead(): void {
    let changed = false;
    for (const p of this.posts) {
      if (!p.read) {
        p.read = true;
        changed = true;
      }
    }
    if (changed) {
      this.version++;
      this.onChange();
    }
  }

  reset(): void {
    this.posts.length = 0;
    this.#pending.length = 0;
    this.#growing.length = 0;
    this.#cooldownUntil.clear();
    this.#variantCursor.clear();
    this.#recentPropCrash = null;
    this.#nowS = 0;
    this.#rng = this.#s.random('phone_apps.everytime');
    this.#campusRng = this.#s.random('phone_apps.everytime.comments');
    this.#seeded = false;
    this.#campus?.reset();
    this.version++;
    this.onChange();
  }

  dispose(): void {
    for (const off of this.#off.splice(0)) off();
    this.#campus?.dispose();
    this.#pending.length = 0;
    this.#growing.length = 0;
    this.#cooldownUntil.clear();
  }
}
