/**
 * The fifth set of dialogue: lost things that went back to their owners, the taxi of 안암, the highest title of the codex with its eleven steps,
 * and talk about the photo arches, murals, rooftop signs, lit crossings, autumn leaves, ceremonial flags, name stones and new things on the squares.
 *
 * dialogue_campus.ts mixes these words with its own, but only for a context that carries deedsV5. The first four sets stay as they were.
 * Names, numbers, keys and masks come from the modules that own them. Nobody says where a lost thing lies, or what is still missing.
 */
import type { Role } from '../../actors/npc_roles.ts';
import { DESIGNS } from '../../places/anam_street_murals/atlas.ts';
import { MURAL_SITES } from '../../places/anam_street_murals/sites.ts';
import type { MuralZone } from '../../places/anam_street_murals/sites.ts';
import { ROOF_SIGNS } from '../../places/anam_rooftop_signs/sites.ts';
import { CROSSWALK_SITES, STRIP_COUNT } from '../../places/anam_smart_crosswalks/sites.ts';
import { CARPET_SITES, DISTRICT_LABELS } from '../../places/campus_autumn_carpet/sites.ts';
import { HEADLINE } from '../../places/campus_photo_frames/sign.ts';
import { CAMERA_V_M, FRAME_COUNT, PHOTO_FRAME_SITES } from '../../places/campus_photo_frames/sites.ts';
import type { PhotoFrameId } from '../../places/campus_photo_frames/sites.ts';
import { CENTRE_HEIGHT_M, POLE_COUNT, POLES, SITE_COUNT as FLAG_ROWS } from '../../places/ku_ceremonial_flags/sites.ts';
import { MONOLITH_COUNT, MONOLITH_SITES } from '../../places/ku_college_monoliths/sites.ts';
import type { MonolithId } from '../../places/ku_college_monoliths/sites.ts';
import { BOLLARD_SITES, RACK_SITES, TABLE_SITES, UMBRELLA_SITES } from '../../places/ku_plaza_props_b4/sites.ts';
import { BEST_STREAK_KEY, countOf, DONE_KEY, TITLE as BEST_DRIVER, TITLE_RIDES } from '../anam_taxi_dispatch/catalog.ts';
import { CODEX_COUNT, CODEX_RANK_KEY, CODEX_RANKS, milestoneById } from '../campus_codex/catalog.ts';
import { ALL_FOUND, FOUND_KEY, ITEM_TOTAL, LOST_FOUND_TITLE, maskOf } from '../campus_lost_and_found/catalog.ts';
import type { CampusLine } from './dialogue_campus.ts';
import type { CampusZone, DialogueContext } from './types.ts';

// ---- what the player has done

export type DeedIdV5 = 'lost_found_first' | 'lost_found_all' | 'taxi_first' | 'taxi_streak' | 'taxi_master' | 'codex_v7_legend';
export type CampusDeedsV5 = ReadonlySet<DeedIdV5>;
export const NO_DEEDS_V5: CampusDeedsV5 = new Set<DeedIdV5>();

/** Rides in a row from which people talk about a driver: as many as the codex asks for. */
export const STREAK_RIDES = ((): number => {
  const rule = milestoneById('taxi_streak')?.rule;
  if (rule?.kind !== 'count') throw new Error('dialogue_campus_v5: the codex counts no taxi rides in a row');
  return rule.target;
})();
/** Index of the highest title in CODEX_RANKS. */
export const LEGEND_RANK = CODEX_RANKS.length - 1;

/** Counters and ranks are whole numbers. Everything else counts as nothing. */
const whole = (v: unknown): number => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0);

/**
 * Reads anything. A value that no game could have written counts as nothing done. Whoever holds the title of a driver is praised for that alone.
 * Until then a first ride and a row of rides are two things to talk about.
 */
export function deedsV5Of(progress: unknown): CampusDeedsV5 {
  if (typeof progress !== 'object' || progress === null) return NO_DEEDS_V5;
  const p = progress as Readonly<Record<string, unknown>>;
  const found = maskOf(p[FOUND_KEY]), rides = countOf(whole(p[DONE_KEY])), streak = countOf(whole(p[BEST_STREAK_KEY]));
  const master = rides >= TITLE_RIDES;
  const done: Readonly<Record<DeedIdV5, boolean>> = {
    lost_found_first: found > 0 && found !== ALL_FOUND, lost_found_all: found === ALL_FOUND,
    taxi_first: rides > 0 && !master, taxi_streak: streak >= STREAK_RIDES && !master, taxi_master: master,
    codex_v7_legend: whole(p[CODEX_RANK_KEY]) === LEGEND_RANK,
  };
  return new Set((Object.keys(done) as DeedIdV5[]).filter((id) => done[id]));
}

// ---- names and numbers

/** A renamed id must not leave a wrong fact behind, so it is an error. */
function named<T extends { readonly id: string }>(list: readonly T[], id: T['id']): T {
  const found = list.find((q) => q.id === id);
  if (!found) throw new Error('dialogue_campus_v5: no entry ' + id);
  return found;
}
const frame = (id: PhotoFrameId): string => named(PHOTO_FRAME_SITES, id).title;
/** What the picture shows behind an arch. */
const view = (id: PhotoFrameId): string => named(PHOTO_FRAME_SITES, id).view.name;
/** Title of the picture on a wall. */
const mural = (id: string): string => DESIGNS[named(MURAL_SITES, id).design].title;
const murals = (zone: MuralZone): number => MURAL_SITES.filter((s) => s.zone === zone).length;
const sign = (id: string): string => named(ROOF_SIGNS, id).name;
const crossing = (id: string): string => named(CROSSWALK_SITES, id).label;
const stone = (id: MonolithId): string => named(MONOLITH_SITES, id).name;
const trees = (kind: 'ginkgo' | 'maple'): number => CARPET_SITES.filter((s) => s.tree.kind === kind).length;

const MURALS = MURAL_SITES.length, SIGNS = ROOF_SIGNS.length, CROSSINGS = CROSSWALK_SITES.length, CARPETS = CARPET_SITES.length;
const OGEORI = CROSSWALK_SITES.filter((s) => s.id.startsWith('anam_ogeori_')).length;
/** The bollards stand in pairs, one on each side of a way. */
const PAIRS = BOLLARD_SITES.length / 2, UMBRELLAS = UMBRELLA_SITES.length, TABLES = TABLE_SITES.length, RACKS = RACK_SITES.length;
/** The year on the name stones, the arches and the crimson flag. */
const FOUNDED = HEADLINE.split(' ').at(-1)!;
const LEGEND = CODEX_RANKS[LEGEND_RANK]!.title, LEGEND_AT = CODEX_RANKS[LEGEND_RANK]!.at, TITLES = CODEX_RANKS.length;

// ---- people who recognise the player

export interface RecognitionV5 { readonly deed: DeedIdV5; readonly role: Role; readonly text: string }
const knows = (deed: DeedIdV5, role: Role, text: string): RecognitionV5 => ({ deed, role, text });

export const RECOGNITIONS_V5: readonly RecognitionV5[] = [
  knows('lost_found_first', 'student_m', '분실물 주인 찾아 준 분 맞죠? 에타에 감사 글이 올라왔더라고요. 혹시 제가 잃어버린 학점도 찾아 주실 수 있나요?'),
  knows('lost_found_first', 'student_padding', '분실물 찾아 준 분이죠? 저는 과잠 주머니에 넣어 둔 것도 못 찾는데, 남의 물건까지 챙기다니 진짜 멋있어요!'),
  knows('lost_found_first', 'guard', '분실물을 주인에게 돌려주셨다고 들었습니다. 덕분에 경비실로 오는 전화가 줄었습니다. 눈썰미가 참 좋으시군요.'),
  knows('lost_found_first', 'nurse', '분실물을 주인한테 돌려주셨다면서요? 사람도 물건도 제자리로 돌아가는 게 제일이에요. 마음이 참 따뜻하세요!'),
  knows('lost_found_first', 'shopkeeper', '분실물 찾아 준 학생이 왔네! 물건을 잃어버리면 밥맛도 없는 법인데, 덕분에 한 사람이 저녁을 맛있게 먹겠어요.'),
  knows('lost_found_first', 'graduate', '분실물을 주인한테 돌려주셨다면서요? 저는 새내기 때 잃어버린 장갑 한 짝을 아직 기다려요. 이제 희망이 좀 생기네요.'),
  knows('lost_found_first', 'barista', '분실물 챙겨 주신 분이죠? 두고 간 물건을 찾아가는 손님 얼굴이 제일 밝거든요. 오늘 커피는 더 정성껏 내릴게요!'),
  knows('lost_found_all', 'student_f', `‘${LOST_FOUND_TITLE}’ 맞죠? 분실물 ${ITEM_TOTAL}개를 전부 주인한테 돌려주셨다면서요! 저도 뭐 잃어버리면 제일 먼저 연락드려도 돼요?`),
  knows('lost_found_all', 'professor', `자네가 ‘${LOST_FOUND_TITLE}’로군. 분실물 ${ITEM_TOTAL}개를 빠짐없이 돌려주었다지? 남의 물건을 제 것처럼 아끼는 마음이 배움의 기본일세.`),
  knows('lost_found_all', 'guard', `분실물 ${ITEM_TOTAL}개가 모두 주인에게 돌아갔습니다. ‘${LOST_FOUND_TITLE}’라는 칭호가 꼭 맞습니다. 경비실을 대표해 감사드립니다.`),
  knows('lost_found_all', 'doctor', `분실물 ${ITEM_TOTAL}개를 모두 찾아 주셨다고요? ‘${LOST_FOUND_TITLE}’께는 걷기 운동을 더 권할 필요가 없겠습니다. 오늘은 무릎을 쉬게 해 주세요.`),
  knows('lost_found_all', 'rider', `‘${LOST_FOUND_TITLE}’를 여기서 뵙네요! 분실물 ${ITEM_TOTAL}개를 전부 주인 손에 전했으면 오배송이 하나도 없는 거잖아요. 기사로서 존경합니다!`),
  knows('lost_found_all', 'cheerleader', `‘${LOST_FOUND_TITLE}’ 등장! 분실물 ${ITEM_TOTAL}개를 모두 돌려준 분께는 함성도 ${ITEM_TOTAL}번이에요. 다 같이 이름부터 외쳐 볼까요?`),
  knows('lost_found_all', 'ta', `분실물 ${ITEM_TOTAL}개를 다 찾아 주고 ‘${LOST_FOUND_TITLE}’ 칭호까지 받으셨다면서요? 제 연구 의욕도 분실 신고하면 접수해 주시나요?`),

  knows('taxi_first', 'student_f', '안암 콜택시 운전 시작하셨다면서요? 지각할 것 같은 날에 제가 손 흔들면 꼭 세워 주세요! 출석은 소중하잖아요.'),
  knows('taxi_first', 'student_padding', '콜택시 기사님 맞죠? 과잠 입고 뛰어오는 손님은 대부분 지각이에요. 아무 말 안 해도 급한 거니까 잘 부탁드려요!'),
  knows('taxi_first', 'professor', '콜택시를 몰기 시작했다지? 손님을 모시는 일은 속도보다 배려일세. 자네 차를 탄 이가 고마워하더라는 말을 들었네.'),
  knows('taxi_first', 'doctor', '콜택시 운행을 시작하셨군요. 손님이 편하려면 기사님 허리부터 편해야 합니다. 한 번 모실 때마다 꼭 기지개를 켜세요.'),
  knows('taxi_first', 'shopkeeper', '콜택시로 손님을 모신다면서요? 택시가 잘 다녀야 우리 골목에 손님도 늘지. 끼니때 들러요, 기사 밥은 든든하게 줄게!'),
  knows('taxi_first', 'rider', '콜택시 시작하셨다면서요? 저는 음식을 나르고 기사님은 사람을 모시네요. 급정거만 줄여도 손님 표정이 확 달라져요!'),
  knows('taxi_first', 'ta', '안암 콜택시 운전하시죠? 채점하다 막차 놓친 조교가 한둘이 아니에요. 늦은 밤에 콜이 울리면 저라고 생각해 주세요.'),
  knows('taxi_streak', 'student_m', `콜택시 손님을 ${STREAK_RIDES}번 이상 연속으로 제시간에 모셨다면서요? 저는 이번 주 내내 연속 지각인데, 내일 아침에 좀 태워 주시면 안 돼요?`),
  knows('taxi_streak', 'guard', `콜택시를 ${STREAK_RIDES}번 이상 연속으로 무사히 운행하셨다고 들었습니다. 정문 앞이 한결 질서 있어 보입니다. 앞으로도 서행 부탁드립니다.`),
  knows('taxi_streak', 'nurse', `콜택시 ${STREAK_RIDES}연속 운행을 해내셨다면서요? 근무 마친 동료가 타자마자 졸 만큼 편했대요. 다음 퇴근길엔 저도 부탁드려요!`),
  knows('taxi_streak', 'rider', `콜택시 ${STREAK_RIDES}연속 성공이라면서요? 연속 기록은 속도보다 부드러운 브레이크에서 나와요. 같은 길을 달리는 사람으로서 인정합니다!`),
  knows('taxi_streak', 'cheerleader', `콜택시 ${STREAK_RIDES}연속 성공! 한 번은 운이어도 ${STREAK_RIDES}번부터는 실력이에요. 기사님 전용 구호 만들어 드릴 테니 창문 열고 달려 주세요!`),
  knows('taxi_streak', 'graduate', `콜택시를 ${STREAK_RIDES}번 이상 연속으로 성공하셨다면서요? 면접 날에는 꼭 그 택시를 타고 싶어요. 그 기운이면 저도 한 번에 붙겠죠?`),
  knows('taxi_streak', 'barista', `콜택시 ${STREAK_RIDES}연속 성공하신 기사님이죠? 급정거 한 번이면 라떼가 다 쏟아지는데, 기사님 차라면 뚜껑 없이도 타겠어요!`),
  knows('taxi_master', 'student_m', `‘${BEST_DRIVER}’ 맞죠? 콜택시 운행 ${TITLE_RIDES}회를 채우셨다면서요. 저는 면허 딴 날 주차장에서 한 시간 동안 못 나왔어요.`),
  knows('taxi_master', 'student_padding', `콜택시 운행 ${TITLE_RIDES}회를 채운 ‘${BEST_DRIVER}’ 맞죠? 과잠 등판에 택시라도 새겨 드려야겠어요. 다음 콜은 저예요!`),
  knows('taxi_master', 'professor', `‘${BEST_DRIVER}’라는 칭호를 받았다지? 콜택시 운행 ${TITLE_RIDES}회를 채운 성실함이면 논문도 끝까지 써내겠네.`),
  knows('taxi_master', 'shopkeeper', `‘${BEST_DRIVER}’가 우리 골목에 오셨네! 콜택시 운행 ${TITLE_RIDES}회를 채운 기사한테는 국밥도 특으로 줘야지. 시동 끄고 천천히 먹고 가요.`),
  knows('taxi_master', 'rider', `콜택시 운행 ${TITLE_RIDES}회를 채운 ‘${BEST_DRIVER}’ 맞죠? 이제 안암 길은 저보다 잘 아시겠어요. 신호 대기 때 만나면 꼭 인사해요!`),
  knows('taxi_master', 'cheerleader', `‘${BEST_DRIVER}’ 등장! 콜택시 운행 ${TITLE_RIDES}회를 다 채운 분께는 경적 대신 박수를 보내야죠. 하나, 둘, 셋, 어흥!`),
  knows('taxi_master', 'graduate', `‘${BEST_DRIVER}’ 기사님이시죠? 콜택시 운행 ${TITLE_RIDES}회를 채우는 동안 안암 이야기는 다 들으셨겠어요. 졸업식 날 저희 부모님도 부탁드려요.`),

  knows('codex_v7_legend', 'student_f', `도감 칭호 ${TITLES}단계를 끝까지 오른 ‘${LEGEND}’이시죠? 저는 이제 포토 아치 칸을 채웠어요. 사진 찍을 때 포즈부터 알려 주세요!`),
  knows('codex_v7_legend', 'professor', `‘${LEGEND}’이라, 이름이 길어도 자네에게는 과하지 않네. 도감 ${CODEX_COUNT}종을 넘기며 학교를 배운 셈이니 그것도 공부일세.`),
  knows('codex_v7_legend', 'doctor', `도감 칭호 ${TITLES}단계 꼭대기에 오르셨다고 들었습니다. ‘${LEGEND}’도 근육통은 피해 가지 못합니다. 발목부터 풀어 주세요.`),
  knows('codex_v7_legend', 'nurse', `칸이 더 늘어난 도감에서도 최고 칭호를 받으셨다면서요? ‘${LEGEND}’을 응원해요! 밤 풍경 칸 채우느라 놓친 잠부터 채우세요.`),
  knows('codex_v7_legend', 'graduate', `‘${LEGEND}’과 같은 때에 학교를 다녔다고 자랑해도 되죠? 도감 ${CODEX_COUNT}종이면 졸업 앨범보다 두꺼운 추억이겠어요.`),
  knows('codex_v7_legend', 'barista', `도감 맨 위 칭호 ‘${LEGEND}’을 단 분이 오셨네요! ${TITLES}단계를 오르는 동안 마신 커피가 몇 잔일까요? 이번 잔은 제가 살게요.`),
  knows('codex_v7_legend', 'ta', `도감 ${CODEX_COUNT}종에서 ${LEGEND_AT}종 이상을 채워야 ‘${LEGEND}’이 되죠? 제 계산으로는 불가능에 가까운데, 반례가 눈앞에 계시네요.`),
];

// ---- news, rumours and tips

type When = Omit<CampusLine, 'text'>;
const tip = (text: string, when: When = {}): CampusLine => ({ text, ...when });
/** The rooftop signs are dark by day, and the strips at the crossings are brightest after dark. Both shine during the whole of this band. */
const NIGHT: When = { bands: ['late'] }, RAIN: When = { sky: 'rain' }, DRY: When = { sky: 'dry' };
const at = (place: CampusZone, when: When = {}): When => ({ zone: place, ...when });

/** On the map of the talks 안암역 and 안암오거리 belong to 'chamsari', 고대앞 to 'main_campus' and 화정체육관 to 'hospital'. */
export const CAMPUS_LINES_V5: Readonly<Record<Role, readonly CampusLine[]>> = {
  student_m: [
    tip(`참살이길 쪽에만 벽화가 ${murals('chamsari')}점 있어요. 그중 ‘${mural('chamsari_west')}’ 앞에 서면 저도 모르게 어흥 포즈를 하게 돼요.`, at('chamsari')),
    tip(`옥상에 ‘${sign('pc')}’ 네온이 켜졌어요. 과제하러 나왔는데 발이 자꾸 저쪽으로 가요. 저 좀 말려 주세요!`, at('chamsari', NIGHT)),
    tip('휴대폰 보면서 걷다가 LED 바닥신호등 덕에 멈췄어요. 고개를 숙여도 빨간불이 보이니까 이건 인정해야죠.', NIGHT),
    tip(`${DISTRICT_LABELS.central_plaza}에 낙엽 카펫이 깔렸어요. 1교시 지각인데 밟는 소리가 좋아서 자꾸 천천히 걷게 돼요.`, at('main_campus')),
    tip(`단과대 표지석이 ${MONOLITH_COUNT}기나 생겼어요. 이제 ‘${stone('political_science')}’ 표지석 앞에서 만나자고 하면 엇갈릴 일은 없겠죠?`),
    tip(`킥보드 거치대가 ${RACKS}곳 생겼어요. 안암역 남쪽에 세워 두고 참살이길로 걸어가면 딱 좋아요. 길 한가운데 세우기는 이제 그만해요!`),
  ],
  student_f: [
    tip(`크림슨 포토 아치 ${FRAME_COUNT}곳 중에 저는 ‘${frame('main_hall')}’ 아치가 제일 좋아요. 아치 안에 ${view('main_hall')} 건물이 쏙 들어오거든요!`),
    tip(`법후 골목 벽화 ${murals('beophu')}점 다 찾아봤어요? 저는 ‘${mural('beophu_31gil')}’ 그림 앞에서 찍은 사진이 제일 마음에 들어요.`, at('beophu')),
    tip(`고개를 들어 봐요. 옥상 네온이 ${SIGNS}기나 켜져 있어서 안암 골목이 영화 세트장 같아요. 목도리 챙겨서 구경 가요!`, NIGHT),
    tip(`${DISTRICT_LABELS.aegi_woods} 낙엽 카펫에는 은행잎이랑 단풍잎이 다 있어요. 노란 잎 하나, 빨간 잎 하나 주워서 책갈피 만들었어요.`, at('science')),
    tip(`의전 게양대에서 깃발 ${POLES.length}장이 나란히 펄럭이는 거 봤어요? 은근히 박자가 맞아서 한참 보게 돼요.`, DRY),
    tip(`비 오는 날엔 건물 앞 우산 거치대부터 찾아요. 캠퍼스에 ${UMBRELLAS}곳 있는데, 똑같은 우산이 많으니까 손잡이에 표시해 두세요!`, RAIN),
  ],
  student_padding: [
    tip(`‘${frame('minju_square')}’ 포토 아치에 서면 뒤로 ${view('minju_square')}이 보여요. 과잠이랑 아치가 둘 다 크림슨이라 얼굴만 둥둥 떠 보이지만요.`, at('main_campus')),
    tip(`동네 벽화 ${MURALS}점 중에 ‘${mural('chamsari_26gil')}’ 앞이 제 자리예요. 과잠 입고 서면 그림이랑 한 세트 같거든요.`),
    tip(`‘${sign('chicken')}’ 옥상 네온이 보이면 통학길 의지가 무너져요. 오늘은 그냥 지나가려고 했는데 벌써 배가 고파요.`, at('chamsari', NIGHT)),
    tip(`${DISTRICT_LABELS.chamsari}에 깔린 단풍 낙엽이 과잠 색이랑 똑같아요. 넘어져도 티가 안 날 것 같은데, 시험해 보지는 않을래요.`, at('chamsari')),
    tip(`단과대 표지석마다 영어 이름도 새겨져 있어요. ‘${stone('sk_future_hall')}’ 표지석 옆에 서서 과잠 등판이랑 같이 찍으면 딱이에요!`),
    tip(`민주광장 북쪽 쉼터에 야외 테이블이 있어요. 캠퍼스를 통틀어 ${TABLES}곳뿐이라, 점심시간에는 과잠부터 걸쳐 놓는 눈치 싸움이 벌어져요.`, at('main_campus')),
  ],
  professor: [
    tip(`젊은 시절 사진은 늘 흐릿했는데, 이제 포토 아치가 ${FRAME_COUNT}곳이나 섰더군. ${CAMERA_V_M}m쯤 물러서면 아치가 다 담기니 참고하게.`),
    tip(`국제관 외벽에 ‘${mural('campus_international')}’ 벽화가 있네. 그림보다 먼저 그 세 단어의 뜻을 새겨 보게.`),
    tip(`${DISTRICT_LABELS.main_hall}에 은행잎과 단풍잎이 함께 낙엽 카펫을 이루었더군. 서두르지 말고 한 장 주워 책갈피로 쓰게.`, at('main_campus')),
    tip(`의전 게양대 ${FLAG_ROWS}곳 모두 가운데에 태극기가 걸려 있네. 양옆 깃대보다 조금 더 높으니, 지날 때 한번 올려다보게.`),
    tip(`단과대 표지석마다 ${FOUNDED}라는 숫자가 새겨져 있지. 학교가 걸어온 시간을 돌에 적어 둔 것이니 가볍게 지나치지 말게.`),
    tip(`호랑이 석재 볼라드가 ${PAIRS}쌍 서 있는 걸 보았나? 들어오는 이를 맞는 모습이니 인사 한마디쯤 건네도 좋겠네.`),
  ],
  guard: [
    tip(`LED 바닥신호등이 횡단보도 ${CROSSINGS}곳에 켜져 있습니다. 초록불이 깜빡이기 시작하면 뛰지 말고 다음 신호를 기다려 주세요.`, NIGHT),
    tip(`의전 게양대는 ${FLAG_ROWS}곳에 모두 ${POLE_COUNT}기입니다. 순찰 때 깃발이 깃대에 감기지 않았는지 하나씩 확인하고 있습니다.`),
    tip(`처음 오신 분께는 단과대 표지석을 찾으시라고 안내합니다. ${MONOLITH_COUNT}기 모두 밤에도 불이 들어와 이름이 잘 보입니다.`),
    tip('정문 앞 호랑이 볼라드는 사람이 먼저 지나가는 길이라는 표시입니다. 그 앞에는 차를 세우지 말아 주세요.', at('main_campus')),
    tip('포토 아치에는 밤에도 조명이 들어옵니다. 촬영은 얼마든지 괜찮지만, 삼각대는 보행로 바깥쪽에 세워 주세요.'),
    tip('정문 안 은행나무 아래에 낙엽이 두껍게 깔렸습니다. 젖은 잎은 미끄러우니 비가 오면 천천히 걸어 주세요.', at('main_campus')),
  ],
  doctor: [
    tip(`‘${crossing('anam_hospital_gate')}’ 횡단보도에 LED 바닥신호등이 켜져 있습니다. 어르신과 건널 때는 초록불이 새로 켜진 뒤에 출발하세요.`, at('hospital', NIGHT)),
    tip('낙엽 카펫 위는 보기보다 미끄럽습니다. 발목을 접질리면 몇 주를 고생하니 보폭을 조금 줄여서 걸으세요.'),
    tip(`캠퍼스에 야외 테이블이 ${TABLES}곳 있습니다. 점심은 모니터 앞 대신 볕이 드는 자리에서 드세요. 소화가 훨씬 편해집니다.`, DRY),
    tip(`‘${stone('tiger_dome')}’ 표지석까지 가볍게 걸어 보세요. 단과대 표지석 ${MONOLITH_COUNT}기를 며칠에 나누어 찾아다니면 좋은 운동이 됩니다.`, at('hospital')),
    tip(`옥상 네온이 ${SIGNS}기나 빛나는 밤에는 몸도 낮인 줄 착각합니다. 잠자리에 들기 전에는 커튼을 꼭 치세요.`, NIGHT),
    tip('게양대 깃발을 올려다보는 동작도 굳은 목에는 좋은 휴식입니다. 한 시간마다 고개를 들고 열까지 세어 보세요.'),
  ],
  nurse: [
    tip('밤 근무 끝나고 길 건널 때 LED 바닥신호등이 참 고마워요. 횡단보도 양쪽 끝에 다 켜지니까 졸린 눈에도 잘 보이거든요.', NIGHT),
    tip('낙엽 카펫에서 사진 찍다 넘어져서 오시는 분이 꼭 있어요. 뒷걸음질은 세 발짝까지만 하기로 저랑 약속해요!'),
    tip('출근길에 게양대 깃발이 힘차게 펄럭이면 오늘도 잘될 것 같아요. 비에 젖어 축 늘어진 날엔 저라도 기운을 내야죠.'),
    tip('하나스퀘어 유리건물 출입구 옆에 우산 거치대가 있어요. 젖은 우산을 들고 들어가면 바닥이 미끄러우니까 꼭 꽂아 두세요.', at('science', RAIN)),
    tip('퇴원하신 분이 크림슨 포토 아치에서 찍은 사진을 보내 주셨어요. 활짝 웃는 얼굴을 보니 제가 다 뿌듯하더라고요.'),
    tip(`교대하고 나오면 ‘${sign('karaoke')}’ 옥상 네온이 반짝여요. 딱 한 곡만 부르고 자면 피로가 다 풀릴 것 같아요.`, at('chamsari', NIGHT)),
  ],
  shopkeeper: [
    tip(`참살이길 벽화 보러 온 손님들이 배고프다며 들어와요. 그림 ${murals('chamsari')}점이 웬만한 간판보다 낫다니까요!`, at('chamsari')),
    tip(`‘${sign('tteok')}’ 옥상 네온 켜진 거 봤어요? 저 불빛만 보면 우리 가게도 하나 올리고 싶다니까. 전기세가 문제지!`, at('chamsari', NIGHT)),
    tip(`‘${crossing('beophu_alley')}’에 LED 바닥신호등이 켜져 있어요. 배고파도 빨간불에는 참아요. 밥은 어디 안 도망가니까!`, at('beophu', NIGHT)),
    tip('가게 앞 낙엽은 쓸다가 그냥 뒀어요. 은행잎 깔린 길이 예쁘다고 손님들이 사진을 찍거든. 쓸어 봐야 내일 또 쌓이지!'),
    tip('안암역 남쪽 골목 초입에 킥보드 거치대가 생겼어요. 가게 문 앞에 세워 두던 학생들이 줄어서 내가 다 고마워요.', at('chamsari')),
    tip('포토 아치에서 사진 찍고 온 학생들은 밥 먹으면서도 사진만 골라요. 국 식기 전에 한술 뜨고 고르라고 잔소리하죠.'),
  ],
  rider: [
    tip(`밤 배달 때는 LED 바닥신호등 색부터 봐요. 안암오거리에만 횡단보도 ${OGEORI}곳에 깔려 있어서 멀리서도 미리 속도를 줄여요.`, at('chamsari', NIGHT)),
    tip(`옥상 네온이 제 길잡이예요. ‘${sign('gym')}’ 간판이 보이면 안암오거리, ‘${sign('copy')}’ 간판이 보이면 안암역 근처예요.`, NIGHT),
    tip(`법후 배달은 벽화로 길을 외워요. ‘${mural('beophu_gym')}’ 벽화가 나오면 체육생활관, 거기서 북악산로만 따라가면 돼요.`),
    tip('킥보드는 꼭 거치대에 세워 주세요! 배달하다 보도에 누운 킥보드를 만나면 국물보다 제 심장이 먼저 내려앉아요.'),
    tip('비 오는 날 낙엽 깔린 길은 얼음판이에요. 단풍 구경은 스쿠터 세워 두고 하는 게 낫다는 걸 넘어져 보고 배웠어요.', RAIN),
    tip(`이공계 배달은 표지석이 답이에요. ‘${stone('engineering')}’이랑 ‘${stone('life_sciences')}’ 이름만 보고 찾아가면 전화 안 해도 돼요.`, at('science')),
  ],
  cheerleader: [
    tip(`게양대 깃발 ${POLE_COUNT}장이 한꺼번에 펄럭이면 응원석 같아요! 깃발 흔드는 맛은 저희가 제일 잘 알죠.`, DRY),
    tip(`‘${mural('beophu_3gil')}’ 벽화 봤어요? 함성이 벽에 그대로 붙어 있는 것 같아요. 그 앞에서는 뱃노래가 저절로 나와요!`),
    tip(`‘${frame('minju_square')}’ 포토 아치에서 단체 사진 찍을 땐 구호부터 외쳐요! 하나, 둘, 셋 대신 어흥 하면 표정이 다 살아나요.`),
    tip(`‘${stone('tiger_dome')}’ 표지석 앞이 저희 집합 장소예요! 영어 이름에 호랑이가 들어 있어서 읽기만 해도 응원가 같아요.`, at('hospital')),
    tip('민주광장 단풍 낙엽을 한 움큼 모아 던지면 크림슨 꽃가루가 돼요! 다 던지고 나서 치우는 것까지가 응원이에요.', at('main_campus')),
    tip(`옥상 네온 ${SIGNS}기가 켜지면 안암이 통째로 응원 무대 같아요! 연습 끝나고 목이 쉬어도 저 불빛을 보면 또 뛰고 싶어요.`, NIGHT),
  ],
  graduate: [
    tip(`졸업 사진은 ‘${frame('central_plaza')}’ 포토 아치를 추천해요. 뒤로 ${view('central_plaza')} 건물이 들어와서 가운만 입으면 그대로 졸업 앨범이에요.`, at('main_campus')),
    tip(`단과대 표지석 ${MONOLITH_COUNT}기를 돌면서 사진을 남기고 있어요. 교양 들으러 다닌 건물까지 다 나오니까 4년이 한 장씩 지나가요.`),
    tip(`게양대 가운데 깃대가 ${CENTRE_HEIGHT_M}m래요. 그 앞에서 사진 찍는 신입생들을 보면 저까지 처음 정문을 지나던 날로 돌아간 기분이에요.`),
    tip(`${DISTRICT_LABELS.squirrel_trail} 단풍 낙엽도 졸업하면 그리울 거라서 발소리까지 아껴 들어요. 후배님은 내년에도 밟을 수 있잖아요.`, at('main_campus')),
    tip(`고대앞 벽화 ${murals('godae_front')}점은 제가 자취하던 골목 근처에 있어요. 붉은 벽돌에 그린 그림을 보면 월세 걱정하던 때가 떠올라요.`),
    tip(`‘${sign('photo')}’ 옥상 네온이 켜졌네요. 증명사진 찍으러 갔다가 졸업 사진까지 예약했어요. 이력서는 아직 비어 있고요.`, at('main_campus', NIGHT)),
  ],
  barista: [
    tip(`참살이길에 ‘${mural('chamsari_shops')}’ 벽화가 있어요. 그림 속 잔에서 김이 나는 것 같아서 볼 때마다 한 잔 내리고 싶어져요.`, at('chamsari')),
    tip(`‘${sign('study')}’ 옥상 네온은 밤새 켜져 있어요. 저 불빛 아래 계신 분들께는 디카페인을 조심스럽게 권해 드려요.`, at('chamsari', NIGHT)),
    tip('낙엽 카펫을 밟고 오신 손님 신발에서 은행잎이 떨어졌어요. 치우기 아까워서 계산대 옆에 붙여 두었어요.'),
    tip('커피는 야외 테이블에서 드셔 보세요. 본관 동편 잔디밭 자리는 바람이 천천히 지나가서 향이 오래 남아요.', DRY),
    tip('LED 바닥신호등 초록불을 보면 말차라떼가 떠올라요. 퇴근길에 그 앞에 서 있으면 내일 메뉴 생각만 하게 돼요.', NIGHT),
    tip('포토 아치 앞에서 저희 컵 들고 찍은 사진은 다 찾아봐요. 크림슨색 아치에는 하얀 컵이 제일 잘 어울려요!'),
  ],
  ta: [
    tip(`‘${stone('science_library')}’ 표지석 앞에서 보자고 하면 다들 안 헤매요. 학회 손님한테는 영어 이름까지 있어서 더 편하고요.`, at('science')),
    tip(`LED 바닥신호등은 횡단보도 ${CROSSINGS}곳 양쪽 끝에 하나씩, 모두 ${STRIP_COUNT}줄이에요. 세어 보느라 신호를 세 번 놓쳤어요.`, NIGHT),
    tip(`‘${sign('copy')}’ 옥상 네온이 켜져 있으면 아직 희망이 있어요. 논문 제본은 늘 마지막 밤에 하게 되더라고요.`, at('chamsari', NIGHT)),
    tip('사이언스플라자 옆 녹지에 야외 테이블이 있어요. 랩 회의를 거기서 하면 발표가 짧아져서 모두가 행복해져요.'),
    tip(`낙엽 카펫 ${CARPETS}곳을 나무로 나누면 은행나무 ${trees('ginkgo')}곳, 단풍나무 ${trees('maple')}곳이에요. 왜 세었냐면, 논문 빼고는 다 재미있거든요.`),
    tip('하나스퀘어 게양대 깃발이 어느 쪽으로 날리는지 보고 바람을 짐작해요. 우리 랩 기상 관측은 이게 전부예요.', at('science', DRY)),
  ],
};

// ---- choosing

type Scene = Pick<DialogueContext, 'role' | 'zone' | 'timeBand' | 'weather'>;

/** True for a line that belongs to a place, an hour or a weather. */
export const isLocalV5 = (l: CampusLine): boolean => (l.zone ?? l.bands ?? l.sky) !== undefined;

/** What this person can say about the fifth set right now. */
export const linesV5For = (c: Scene): readonly CampusLine[] => CAMPUS_LINES_V5[c.role].filter((l) =>
  (l.zone === undefined || l.zone === c.zone) && (l.bands === undefined || l.bands.includes(c.timeBand)) && (l.sky === undefined || (l.sky === 'rain') === (c.weather === 'rain')));

/** What this person says about the deeds of the fifth set. */
export const praiseV5For = (role: Role, deeds: CampusDeedsV5): readonly string[] =>
  RECOGNITIONS_V5.filter((r) => r.role === role && deeds.has(r.deed)).map((r) => r.text);
