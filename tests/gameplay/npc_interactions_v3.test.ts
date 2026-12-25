/**
 * NPC dialogue V3: the club fair, the running club, the history walk, the buskers, the cat shelters, the delivery job and the new props.
 * Checked: the words, their facts against the modules that own them, when somebody recognises the player, damaged saves, when a line fits,
 * that a talk still looks at the save only once, and that callers without deedsV3 get exactly what they got before.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { ROLES } from '../../src/actors/npc_roles.ts';
import type { Role } from '../../src/actors/npc_roles.ts';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { createPlaces } from '../../src/app/places.ts';
import { createQuality } from '../../src/app/quality.ts';
import { createRandom } from '../../src/app/random.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { BEST_STREAK_KEY, comboBonus, DELIVERY_ORDERS, DONE_KEY, FRAGILE_FACTOR, landingLoss, PICKUP_HUBS } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { CODEX_COUNT, CODEX_RANKS } from '../../src/gameplay/campus_codex/catalog.ts';
import { PRESS_KEY } from '../../src/gameplay/campus_jobs/catalog.ts';
import { ACE_TITLE, COMPLETE_KEY, COUNTDOWN_S, COURSES, recordKey } from '../../src/gameplay/campus_running_club/catalog.ts';
import type { Game } from '../../src/gameplay/game.ts';
import { buildGreeting, buildGreetReply } from '../../src/gameplay/npc_interactions/dialogue.ts';
import { CAMPUS_LINES, deedsOf, NO_DEEDS, readTalkDeeds, RECOGNITIONS } from '../../src/gameplay/npc_interactions/dialogue_campus.ts';
import type { DeedId } from '../../src/gameplay/npc_interactions/dialogue_campus.ts';
import {
  ACE_STARS, CAMPUS_LINES_V3, deedsV3Of, isLocalV3, linesV3For, MASTER_STREAK, NO_DEEDS_V3, praiseV3For, RECOGNITIONS_V3, RUNNER_STARS,
} from '../../src/gameplay/npc_interactions/dialogue_campus_v3.ts';
import type { DeedIdV3 } from '../../src/gameplay/npc_interactions/dialogue_campus_v3.ts';
import { createNpcInteractions, npcInteractionsOf } from '../../src/gameplay/npc_interactions/module.ts';
import { resolveCampusZone } from '../../src/gameplay/npc_interactions/types.ts';
import type { CampusZone, DialogueContext, TimeBand } from '../../src/gameplay/npc_interactions/types.ts';
import { KIOSK_SITES, LANTERN_SITES, PAYPHONE_SITES, RECYCLING_SITES } from '../../src/places/anam_v4_props_b2/sites.ts';
import { ALL_TIPPED, BUSK_FROM_MIN, BUSK_TO_MIN, BUSKING_SITES, COUNT_KEY, TIPPED_KEY } from '../../src/places/campus_busking/sites.ts';
import { BOARD_LINES } from '../../src/places/campus_cat_shelters/atlas.ts';
import { CATS } from '../../src/places/campus_cat_shelters/cats.ts';
import { ALL_FED, COMPLETE_TITLE as CAT_TITLE, FED_KEY, SHELTER_COUNT, SHELTER_SITES } from '../../src/places/campus_cat_shelters/sites.ts';
import { BOOTH_TEXTS } from '../../src/places/campus_club_fair/booths.ts';
import { ALL_VISITED, BOOTH_COUNT, COMPLETE_TITLE as FAIR_TITLE, VISITED_KEY } from '../../src/places/campus_club_fair/sites.ts';
import { ALL_READ, COMPLETE_TITLE as HISTORY_TITLE, HISTORY_SITES, READ_KEY, SITE_COUNT } from '../../src/places/campus_history_walk/sites.ts';
import { HISTORY_STORIES } from '../../src/places/campus_history_walk/stories.ts';
import { TRUCK_SITES } from '../../src/places/ku_signature_props/sites.ts';

const ZONES: readonly CampusZone[] = ['main_campus', 'science', 'chamsari', 'beophu', 'hospital'];
/** Noon and dusk are in it, because the buskers begin in the middle of an afternoon and stop in the middle of a night. */
const HOURS: readonly (readonly [TimeBand, number])[] = [['morning', 480], ['lunch', 750], ['afternoon', 870], ['afternoon', 960], ['late', 1350], ['late', 60]];
const LINES = ROLES.flatMap((role) => CAMPUS_LINES_V3[role].map((line) => ({ role, ...line })));
const TEXTS = [...RECOGNITIONS_V3.map((r) => r.text), ...LINES.map((l) => l.text)];
const PRAISE = new Set(RECOGNITIONS_V3.map((r) => r.text)), NEWS = new Set(LINES.map((l) => l.text));
const read = (path: string): string => readFileSync(new URL('../../src/gameplay/npc_interactions/' + path, import.meta.url), 'utf8');

/** The second set names the size and two titles of the codex, which grow with it. Hashes leave them out. */
const plain = (t: string): string =>
  t.replaceAll('도감 ' + CODEX_COUNT + '종', '도감').replaceAll(CODEX_RANKS.at(-1)!.title, '최고 칭호').replaceAll(CODEX_RANKS[0]!.title, '첫 칭호');

const context = (over: Partial<DialogueContext> = {}): DialogueContext => ({
  role: 'student_m', studentRank: 'peer', clockMinutes: 960, timeBand: 'afternoon', weather: 'clear', zone: 'main_campus', credits: 30, warningLevel: 0,
  affinity: 0, recentIncident: false, deeds: NO_DEEDS, deedsV3: NO_DEEDS_V3, heard: new Set(), ...over,
});
const stream = (seed: number): (() => number) => createRandom(seed).stream('npc');
const wordsFor = (deed: DeedIdV3, role: Role): readonly string[] => praiseV3For(role, new Set([deed]));

/** Records of all courses: the slowest times for this many stars, with some tenths on top. */
const runs = (stars: 1 | 2 | 3, late = 0): Record<string, number> =>
  Object.fromEntries(COURSES.map((c) => [recordKey(c.id), [c.bronzeS, c.silverS, c.goldS][stars - 1]! * 10 + late]));
const first = COURSES[0]!, second = COURSES[1]!;
/** For every deed: a save where it is only just done, and one that is a single step short of it. */
const CASES: Readonly<Record<DeedIdV3, readonly [done: Record<string, number>, short: Record<string, number>]>> = {
  club_some: [{ [VISITED_KEY]: 0b100 }, { [VISITED_KEY]: 0 }],
  club_all: [{ [VISITED_KEY]: ALL_VISITED }, { [VISITED_KEY]: ALL_VISITED - 1 }],
  run_stars: [{ [recordKey(first.id)]: first.goldS * 10 }, { [recordKey(first.id)]: first.goldS * 10 + 1 }],
  run_ace: [runs(3), { ...runs(3), [recordKey(second.id)]: second.goldS * 10 + 1 }],
  history_some: [{ [READ_KEY]: 0b1000 }, { [READ_KEY]: 0 }],
  history_all: [{ [READ_KEY]: ALL_READ }, { [READ_KEY]: ALL_READ - 1 }],
  busk_some: [{ [TIPPED_KEY]: 0b10, [COUNT_KEY]: 1 }, { [TIPPED_KEY]: 0, [COUNT_KEY]: 0 }],
  busk_all: [{ [TIPPED_KEY]: ALL_TIPPED, [COUNT_KEY]: 3 }, { [TIPPED_KEY]: ALL_TIPPED - 1, [COUNT_KEY]: 3 }],
  cat_some: [{ [FED_KEY]: 0b10000 }, { [FED_KEY]: 0 }],
  cat_all: [{ [FED_KEY]: ALL_FED }, { [FED_KEY]: ALL_FED - 1 }],
  delivery_first: [{ [DONE_KEY]: 1, [BEST_STREAK_KEY]: 1 }, { [DONE_KEY]: 0, [BEST_STREAK_KEY]: 0 }],
  delivery_master: [{ [DONE_KEY]: 3, [BEST_STREAK_KEY]: 3 }, { [DONE_KEY]: 3, [BEST_STREAK_KEY]: 2 }],
};
const DEEDS = Object.keys(CASES) as DeedIdV3[];

const TOPICS = {
  cat: /급식소|고양이/, busking: /버스킹|무대에서/, history: /역사|보성전문|의거|승격|사적|고연전|박동진|패널/, delivery: /배달|픽업존/, truck: /푸드트럭/, coffee: /커피 키오스크/,
  bins: /분리수거함/, lantern: /석등/, phone: /공중전화/, club: /박람회|KU-BOT/, run: /러닝 크루/,
} as const;

// ---- the words

test('V3-1. 분량: 업적 인지도 40종 이상, 소문·꿀팁 60종 이상, 합계 100종 이상', () => {
  assert.ok(RECOGNITIONS_V3.length >= 40, 'recognitions: ' + RECOGNITIONS_V3.length);
  assert.ok(LINES.length >= 60, 'lines: ' + LINES.length);
  assert.ok(TEXTS.length >= 100);
});

test('V3-2. 전수: 중복 0, 미치환 자리표시 0, 한국어, 길이 적정', () => {
  assert.equal(new Set(TEXTS).size, TEXTS.length, 'a line exists twice');
  for (const t of TEXTS) {
    assert.doesNotMatch(t, /[{}$]|undefined|null|NaN|\[object/, t);
    assert.ok((t.match(/[가-힣]/g) ?? []).length >= t.replace(/\s/g, '').length * 0.6, 'mostly Korean: ' + t);
    assert.ok(t.length >= 25 && t.length <= 85, t.length + ' letters: ' + t);
    assert.match(t, /[.!?…]$/, t);
    assert.equal(t, t.trim());
    assert.doesNotMatch(t, / {2}/, t);
  }
});

test('V3-3. 기존 대사와 겹치지 않고, 기존 V2 목록은 한 글자도 바뀌지 않았다', () => {
  const old = new Set([...RECOGNITIONS.map((r) => r.text), ...ROLES.flatMap((role) => CAMPUS_LINES[role].map((l) => l.text))]);
  const source = read('dialogue.ts');
  for (const t of TEXTS) {
    assert.ok(!old.has(t), t);
    assert.ok(!source.includes(t), t);
  }
  // Taken from main 1a75620, before dialogue_campus_v3.ts existed.
  assert.equal(createHash('sha256').update(plain(JSON.stringify([CAMPUS_LINES, RECOGNITIONS]))).digest('hex'), '94ead5cd88654b935e77785c1929d4362b0b58e563df510c6345da7075604487');
});

test('V3-4. 저장소의 모든 역할이 소문 5종 이상, 주제 3가지 이상, 업적 반응 3종 이상을 가진다', () => {
  assert.deepEqual(Object.keys(CAMPUS_LINES_V3).sort(), [...ROLES].sort());
  for (const role of ROLES) {
    const own = CAMPUS_LINES_V3[role];
    assert.ok(own.length >= 5, role + ' has ' + own.length);
    const topics = Object.values(TOPICS).filter((form) => own.some((l) => form.test(l.text)));
    assert.ok(topics.length >= 3, role + ' knows ' + topics.length + ' topics');
    assert.ok(RECOGNITIONS_V3.filter((r) => r.role === role).length >= 3, role + ' recognises too little');
  }
});

test('V3-5. 신규 콘텐츠 11가지를 각각 두 역할 이상이 소문으로 전하고, 모든 소문이 그중 하나를 말한다', () => {
  for (const [topic, form] of Object.entries(TOPICS)) assert.ok(new Set(LINES.filter((l) => form.test(l.text)).map((l) => l.role)).size >= 2, topic);
  assert.deepEqual(LINES.filter((l) => !Object.values(TOPICS).some((form) => form.test(l.text))).map((l) => l.text), []);
  assert.ok(CAMPUS_LINES_V3.rider.filter((l) => /배달/.test(l.text)).length >= 5, 'the rider talks about the job');
  assert.ok(CAMPUS_LINES_V3.shopkeeper.filter((l) => /배달/.test(l.text)).length >= 3, 'so does the shopkeeper');
});

test('V3-6. 말투: 교수는 하게체, 경비원과 의사는 합쇼체, 나머지는 해요체를 쓴다', () => {
  const of = (role: Role): string[] => [...CAMPUS_LINES_V3[role].map((l) => l.text), ...RECOGNITIONS_V3.filter((r) => r.role === role).map((r) => r.text)];
  for (const t of of('professor')) {
    assert.doesNotMatch(t, /(요|니다)[.!?…]/, t);
    assert.match(t, /(게|네|세|군|지)[.?]/, t);
  }
  for (const role of ['guard', 'doctor'] as const) for (const t of of(role)) assert.match(t, /니다[.!]|세요[.!]/, t);
  for (const role of ROLES) if (role !== 'professor') for (const t of of(role)) {
    assert.doesNotMatch(t, /(보게|일세|하네|했네|다네)[.!?]/, role + ' sounds like a professor: ' + t);
    if (role !== 'shopkeeper' && role !== 'rider') assert.match(t, /(요|니다|죠)[.!?]/, t);
  }
});

test('V3-7. 조사: 따옴표로 묶은 이름과 고양이 이름 뒤의 조사가 받침과 맞는다', () => {
  const closed = (word: string): boolean => (word.charCodeAt(word.length - 1) - 0xac00) % 28 !== 0;
  let seen = 0;
  for (const t of TEXTS) for (const [, before, particle] of t.matchAll(/([가-힣])’(은|는|이|가|을|를|과|와)(?=[ ,.])/g)) {
    assert.equal('은이을과'.includes(particle!), closed(before!), t);
    seen++;
  }
  assert.ok(seen >= 3, String(seen));
  for (const { name } of CATS) {
    assert.equal(closed(name), false, name);
    for (const t of TEXTS) assert.doesNotMatch(t, new RegExp(name + '(은|을|과)[ ,.]'), t);
  }
});

// ---- the facts

const numbersIn = (form: RegExp): number[] => TEXTS.flatMap((t) => [...t.matchAll(form)].map((m) => Number(m[1]!.replace(',', ''))));
const says = (form: RegExp, right: number): void => {
  const found = numbersIn(form);
  assert.ok(found.length > 0, 'nobody mentions ' + form);
  for (const n of found) assert.equal(n, right, String(form));
};

test('V3-8. 고양이: 다섯 이름과 급식소 수, 사료 외 음식 금지가 급식소 모듈과 맞는다', () => {
  assert.deepEqual(CATS.map((c) => c.name), ['치즈', '턱시도', '삼색이', '까망이', '고등어']);
  assert.equal(SHELTER_COUNT, 5);
  says(/급식소 (\d+)곳/g, SHELTER_COUNT);
  says(/급식소가 (\d+)곳/g, SHELTER_COUNT);
  for (const { name } of CATS) assert.ok(LINES.some((l) => l.text.includes(name)), name);
  assert.ok(LINES.some((l) => CATS.every((c) => l.text.includes(c.name))), 'somebody knows all five');
  assert.ok(LINES.some((l) => l.role === 'guard' && l.text.includes('‘' + BOARD_LINES[1] + '’')), 'the words of the notice board');
  assert.ok(LINES.filter((l) => /사료만|사람 음식은 안|사료 외/.test(l.text)).length >= 3);
  const zoneOf = (id: string): CampusZone => resolveCampusZone(SHELTER_SITES.find((s) => s.id === id)!);
  assert.equal(zoneOf('aegineung_cheese'), 'science');
  assert.equal(zoneOf('sk_future_tuxedo'), 'main_campus');
  assert.match(CATS[4]!.trait, /본관 앞길을 하루 두 번/);
  assert.match(CATS[2]!.trait, /발소리만 듣고 단골/);
  assert.match(CATS[3]!.trait, /응원 소리에도 놀라지 않/);
});

test('V3-9. 버스킹: 시간, 비 오는 날 휴무, 무대 3곳과 곡 이름이 공연 모듈과 맞는다', () => {
  assert.deepEqual([BUSK_FROM_MIN, BUSK_TO_MIN, BUSKING_SITES.length], [900, 1410, 3]);
  assert.ok(LINES.some((l) => l.text.includes('15:00부터 23:30까지')) && LINES.some((l) => l.text.includes('오후 3시부터 밤 11시 30분까지')));
  assert.ok(LINES.some((l) => /버스킹은.*비 오면 쉬/.test(l.text)) && LINES.some((l) => l.sky === 'rain' && /버스킹도 쉬/.test(l.text)));
  says(/무대 (\d+)곳/g, BUSKING_SITES.length);
  for (const [i, place] of ['민주광장', '참살이길', '하나스퀘어'].entries()) {
    assert.ok(BUSKING_SITES[i]!.label.startsWith(place));
    assert.ok(LINES.some((l) => l.busking && l.text.includes(place)), place);
    assert.ok(TEXTS.some((t) => t.includes('‘' + BUSKING_SITES[i]!.song + '’')), BUSKING_SITES[i]!.song);
  }
});

test('V3-10. 역사: 연도와 사실이 모두 패널 원문에 있다', () => {
  const story = (id: string): string => { const s = HISTORY_STORIES.find((q) => q.id === id)!; return [s.title, ...s.panel, ...s.body].join(' '); };
  const facts: readonly (readonly [said: RegExp, id: string, source: readonly RegExp[]])[] = [
    [/이용익이 보성전문학교를 세운 뜻이 교육구국/, 'boseong_1905', [/1905년 5월 5일/, /이용익/, /교육구국/]],
    [/박동진의 설계로 1933년에 착공해 1934년에 준공/, 'main_hall_1934', [/박동진이 설계/, /1933년 9월에 착공/, /1934년 9월에 준공/, /화강석/, /고딕 양식/]],
    [/사적 제285호/, 'main_hall_1934', [/사적 제285호/]],
    [/승격한 해가 1946년/, 'university_1946', [/1946년 8월/, /정법대학, 경상대학, 문과대학/]],
    [/1960년 4월 18일, 학생 3,000여 명이 본관 앞에서 선언문을 채택/, 'april18_1960', [/1960년 4월 18일, 학생 3,000여 명이 본관 앞/, /선언문을 채택/]],
    [/1965년에 야구, 농구, 빙구, 럭비, 축구로 다시 열렸/, 'goyeonjeon_1965', [/1965년에 다시 열렸/, /야구, 농구, 빙구, 럭비, 축구/]],
    [/하나스퀘어 준공이 2006년 8월/, 'science_med_campus', [/2006년 8월 28일.*하나스퀘어의 준공식/]],
    [/메디컴플렉스 신관은 2023년 7월에 운영을 시작/, 'science_med_campus', [/2023년 7월에 운영을 시작/]],
  ];
  for (const [said, id, source] of facts) {
    assert.ok(LINES.some((l) => said.test(l.text)), 'nobody says ' + said);
    for (const form of source) assert.match(story(id), form);
  }
  const all = HISTORY_STORIES.map((s) => story(s.id)).join(' ') + HISTORY_SITES.map((s) => s.year + '년').join(' ');
  for (const t of TEXTS) for (const [year] of t.matchAll(/(?:19|20)\d\d년/g)) assert.ok(all.includes(year), year + ': ' + t);
  assert.equal(SITE_COUNT, 6);
  says(/패널(?:이)? (\d+)곳/g, SITE_COUNT);
  says(/역사 산책 (\d+)곳/g, SITE_COUNT);
  assert.match(HISTORY_SITES.find((s) => s.id === 'april18_1960')!.place, /민주광장 서쪽/);
  assert.match(HISTORY_SITES.find((s) => s.id === 'boseong_1905')!.place, /정문 안쪽/);
});

test('V3-11. 배달: 픽업존 3곳, 충격에 약한 국물과 음료, 연속 보너스, 메뉴와 도착지가 주문표와 맞는다', () => {
  assert.equal(PICKUP_HUBS.length, 3);
  says(/픽업존은 (\d+)곳/g, 3);
  says(/픽업존이 (\d+)곳/g, 3);
  assert.deepEqual(PICKUP_HUBS.map((h) => h.label.slice(0, 2)), ['참살', '안암', '법후']);
  for (const role of ['rider', 'shopkeeper'] as const) assert.ok(CAMPUS_LINES_V3[role].some((l) => /참살이길, 안암역, 법후/.test(l.text) && /픽업존/.test(l.text)), role);
  assert.ok(FRAGILE_FACTOR > 1 && landingLoss(20, 9) > 0);
  assert.ok(CAMPUS_LINES_V3.rider.some((l) => /국물이랑 음료는 충격에 약/.test(l.text)) && CAMPUS_LINES_V3.barista.some((l) => /음료는 충격에 약/.test(l.text)));
  assert.equal(MASTER_STREAK, 3);
  assert.ok(comboBonus(MASTER_STREAK) > comboBonus(MASTER_STREAK - 1) && comboBonus(MASTER_STREAK) === comboBonus(99));
  assert.ok(CAMPUS_LINES_V3.rider.some((l) => l.text.includes(MASTER_STREAK + '연속부터는 한 건에 ' + comboBonus(3).toLocaleString('ko-KR') + '원')));
  const order = (id: string) => DELIVERY_ORDERS.find((o) => o.id === id)!;
  assert.deepEqual([order('beophu_gukbap').hubId, order('beophu_gukbap').dropId, order('beophu_gukbap').fragile], ['hub_beophu', 'sk_future', true]);
  assert.deepEqual([order('chamsari_americano').dropId, order('chamsari_americano').fragile, order('anam_jeyuk').dropId], ['hana_square', true, 'central_library']);
  assert.deepEqual([order('chamsari_gimbap').dropId, order('chamsari_gimbap').menu], ['anam_hospital', '병원 야근 김밥·어묵']);
});

test('V3-12. V4 명소: 푸드트럭 2대, 커피 키오스크 3곳, 분리수거함 6곳, 석등 6곳, 공중전화 4곳과 위치', () => {
  assert.deepEqual([TRUCK_SITES, KIOSK_SITES, RECYCLING_SITES, LANTERN_SITES, PAYPHONE_SITES].map((s) => s.length), [2, 3, 6, 6, 4]);
  says(/(\d)대(?:예요|라기에)/g, TRUCK_SITES.length);
  says(/커피 키오스크(?:가)? (\d+)곳/g, KIOSK_SITES.length);
  says(/분리수거함(?:은|에) .*?(\d+)곳/g, RECYCLING_SITES.length);
  says(/석등이 (\d+)곳/g, LANTERN_SITES.length);
  says(/공중전화 부스가 (\d+)곳/g, PAYPHONE_SITES.length);
  const at = (sites: readonly { readonly label: string }[], ...places: readonly RegExp[]): void => { for (const p of places) assert.ok(sites.some((s) => p.test(s.label)), String(p)); };
  at(TRUCK_SITES, /민주광장/, /하나스퀘어/);
  at(KIOSK_SITES, /고려대역 3번 출구/, /과학도서관 서쪽/);
  at(RECYCLING_SITES, /본관/, /민주광장/, /하나스퀘어/, /참살이길/, /법후/);
  at(LANTERN_SITES, /인촌기념관 남쪽 산책로/, /본관 서측 돌길/, /본관 동측 돌길/);
  at(PAYPHONE_SITES, /안암역 3번 출구 동쪽 길가/, /안암병원 앞 정류장 옆/);
});

test('V3-13. 러닝 크루와 박람회: 코스 수, 별 수, 거리, 칭호, 부스가 각 모듈과 맞는다', () => {
  assert.deepEqual([COURSES.length, ACE_STARS, RUNNER_STARS, COUNTDOWN_S, BOOTH_COUNT], [3, 9, 3, 3, 6]);
  says(/별 (\d+)개/g, ACE_STARS);
  says(/코스(?:가)? (\d+)개/g, COURSES.length);
  says(/출발 전에 (\d+)초/g, COUNTDOWN_S);
  says(/(\d+)m라서/g, Math.min(...COURSES.map((c) => c.lengthM)));
  says(/부스 (\d+)곳/g, BOOTH_COUNT);
  says(/천막 (\d+)동/g, BOOTH_COUNT);
  assert.equal(COURSES[2]!.checkpoints.at(-1)!.name, '참살이길');
  assert.ok(COURSES[1]!.checkpoints.some((c) => /다람쥐길/.test(c.name)));
  const titles: readonly (readonly [DeedIdV3, string])[] = [['club_all', FAIR_TITLE], ['run_ace', ACE_TITLE], ['history_all', HISTORY_TITLE], ['cat_all', CAT_TITLE]];
  for (const [deed, title] of titles) assert.ok(RECOGNITIONS_V3.some((r) => r.deed === deed && r.text.includes('‘' + title + '’')), title);
  assert.equal(CAT_TITLE, '고대 냥이 수호자');
  const booth = (id: string): string => JSON.stringify(BOOTH_TEXTS.find((b) => b.id === id));
  assert.match(booth('robotics'), /다람쥐를 보고 멈추는데, 그건 의도한 기능/);
  assert.match(booth('photo'), /호영회.*같은 돌계단을 아침, 점심, 해 질 녘/);
  assert.match(booth('volunteer'), /안암나눔 봉사단.*분수 나눗셈/);
  assert.match(booth('cheer'), /북을 한 번 치면 광장 건너편에서도/);
});

// ---- what the player has done

test('V3-14. 진행도 요약: 업적 12종이 달성하면 켜지고, 한 걸음 모자라면 꺼져 있다', () => {
  assert.equal(deedsV3Of({}).size, 0);
  assert.equal(DEEDS.length, 12);
  for (const deed of DEEDS) {
    const [done, short] = CASES[deed];
    assert.deepEqual([...deedsV3Of(done)], [deed], deed + ' is done, and nothing else is told');
    assert.ok(!deedsV3Of(short).has(deed), deed + ' is not done yet');
  }
});

test('V3-15. 진행도 요약: 완주 직전에는 낮은 단계를 말하고, 완주하면 높은 단계만 말한다', () => {
  const steps: readonly (readonly [DeedIdV3, DeedIdV3])[] = [
    ['club_some', 'club_all'], ['run_stars', 'run_ace'], ['history_some', 'history_all'], ['busk_some', 'busk_all'], ['cat_some', 'cat_all'], ['delivery_first', 'delivery_master'],
  ];
  for (const [low, high] of steps) {
    assert.deepEqual([...deedsV3Of(CASES[high][1])], [low], 'one step short of ' + high);
    assert.deepEqual([...deedsV3Of(CASES[high][0])], [high]);
  }
  assert.deepEqual([...deedsV3Of(runs(1))], ['run_stars'], 'three courses with one star each are three stars');
  assert.deepEqual([...deedsV3Of(runs(1, 1))], [], 'too slow for any star');
  assert.deepEqual([...deedsV3Of({ [COMPLETE_KEY]: 1 })], ['run_ace'], 'the bonus is only paid for nine stars');
  assert.deepEqual([...deedsV3Of({ [COUNT_KEY]: 4 })], ['busk_some'], 'the number of tips tells of a tip as well');
  assert.deepEqual([...deedsV3Of(Object.assign({}, ...steps.map(([, high]) => CASES[high][0])))].sort(), steps.map(([, high]) => high).sort());
});

test('V3-16. 깨진 값: NaN, 음수, 소수, 문자열, 범위를 넘은 마스크는 0으로 치고 던지지 않는다', () => {
  for (const bad of [null, undefined, 7, 'save', [], true]) assert.equal(deedsV3Of(bad).size, 0);
  const keys = [...new Set([...DEEDS.flatMap((d) => Object.keys(CASES[d][0])), COMPLETE_KEY])];
  assert.equal(keys.length, 4 + 1 + COURSES.length + 1 + 2, 'every key of the six activities');
  for (const value of [NaN, Infinity, -Infinity, -1, 0, 0.5, 3.5, 700.5, '3', '63', null, undefined, {}, [], true]) {
    assert.deepEqual([...deedsV3Of(Object.fromEntries(keys.map((k) => [k, value])))], [], String(value));
    for (const key of keys) assert.deepEqual([...deedsV3Of({ [key]: value })], [], key + ' ' + String(value));
  }
  for (const [key, all] of [[VISITED_KEY, ALL_VISITED], [READ_KEY, ALL_READ], [TIPPED_KEY, ALL_TIPPED], [FED_KEY, ALL_FED]] as const) {
    for (const over of [all + 1, all * 2 + 1, 1e9]) assert.equal(deedsV3Of({ [key]: over }).size, 0, key + ' ' + over);
  }
  assert.equal(deedsV3Of({ [COMPLETE_KEY]: 2 }).size, 0);
  // One damaged value takes nothing away from the others.
  assert.deepEqual([...deedsV3Of({ [FED_KEY]: NaN, [READ_KEY]: ALL_READ, [DONE_KEY]: 'x' })], ['history_all']);
});

test('V3-17. 세이브 읽기: 한 번만 읽고, 없음, 손상, 예외, 망가진 진행도는 모두 업적 없음이다', () => {
  const save = (answer: () => unknown) => ({ read: answer }) as unknown as Parameters<typeof readTalkDeeds>[0];
  const trap = new Proxy({}, { get: () => { throw new Error('broken'); } });
  for (const answer of [
    () => ({ status: 'empty' }), () => ({ status: 'corrupt' }), () => { throw new Error('storage'); }, () => null, () => ({ status: 'ok' }),
    () => ({ status: 'ok', save: { progress: null } }), () => ({ status: 'ok', save: { progress: trap } }),
  ]) assert.deepEqual(readTalkDeeds(save(answer)), { deeds: NO_DEEDS, deedsV3: NO_DEEDS_V3 });
  let reads = 0;
  const both = readTalkDeeds(save(() => { reads++; return { status: 'ok', save: { progress: { [PRESS_KEY]: 1, ...CASES.cat_all[0] } } }; }));
  assert.equal(reads, 1);
  assert.deepEqual([[...both.deeds], [...both.deedsV3]], [['press'], ['cat_all']]);
});

// ---- who recognises the player

test('V3-18. 업적마다 세 역할 이상이 서로 다른 말로 알아보고, 달성 전에는 아무도 말하지 않는다', () => {
  for (const deed of DEEDS) {
    const own = RECOGNITIONS_V3.filter((r) => r.deed === deed);
    assert.ok(new Set(own.map((r) => r.role)).size >= 3, deed);
    assert.equal(new Set(own.map((r) => r.text)).size, own.length);
  }
  for (const role of ROLES) {
    const rng = stream(5), ctx = context({ role });
    for (let i = 0; i < 200; i++) assert.ok(!PRAISE.has(buildGreeting(ctx, rng)) && !PRAISE.has(buildGreetReply(ctx, rng)), role);
  }
});

test('V3-19. 세이브에서 첫마디까지: 달성하면 어울리는 역할이 바로 알아보고, 다른 역할은 모른다', () => {
  for (const deed of DEEDS) for (const role of ROLES) for (let seed = 0; seed < 6; seed++) {
    const words = wordsFor(deed, role), said = buildGreeting(context({ role, deedsV3: deedsV3Of(CASES[deed][0]) }), stream(seed));
    if (words.length) assert.ok(words.includes(said), [deed, role, said].join(' | '));
    else assert.ok(!PRAISE.has(said), [deed, role, said].join(' | '));
  }
  const pairs: readonly (readonly [DeedIdV3, Role])[] = [
    ['club_all', 'cheerleader'], ['run_ace', 'doctor'], ['history_all', 'professor'], ['busk_all', 'barista'], ['cat_all', 'nurse'], ['delivery_first', 'rider'],
    ['delivery_master', 'rider'], ['delivery_master', 'shopkeeper'],
  ];
  for (const [deed, role] of pairs) assert.ok(wordsFor(deed, role).length > 0, deed + ' ' + role);
});

test('V3-20. 직전 사고와 학사경고가 먼저이고, V2 업적과 V3 업적은 한 번씩 차례로 말한다', () => {
  const deedsV3 = new Set(DEEDS);
  for (const role of ROLES) {
    const heard = new Set<string>();
    assert.match(buildGreeting(context({ role, deedsV3, heard, recentIncident: true }), () => 0), /소동|사고|소란|놀랐/);
    assert.match(buildGreeting(context({ role, deedsV3, heard, warningLevel: 2 }), () => 0), /학사경고 2단계/);
    assert.equal(heard.size, 0);
  }
  const heard = new Set<string>(), rng = stream(11), deeds = new Set<DeedId>(['speed_all', 'stalls_all']);
  const ctx = context({ role: 'rider', deeds, deedsV3: new Set<DeedIdV3>(['delivery_master', 'run_stars']), heard });
  const old = new Set(RECOGNITIONS.map((r) => r.text)), opening = Array.from({ length: 4 }, () => buildGreeting(ctx, rng));
  assert.equal(new Set(opening).size, 4);
  assert.deepEqual([opening.filter((t) => old.has(t)).length, opening.filter((t) => PRAISE.has(t)).length], [2, 2]);
});

test('V3-21. 업적이 아무리 많아도 이미 한 칭찬은 첫마디의 4분의 1쯤만 차지하고, 오래된 것부터 돌아가며 말한다', () => {
  const old = new Set(RECOGNITIONS.map((r) => r.text)), deeds = new Set(RECOGNITIONS.map((r) => r.deed)), deedsV3 = new Set(DEEDS);
  for (const role of ROLES) {
    const ctx = context({ role, deeds, deedsV3 }), rng = stream(11);
    const all = [...RECOGNITIONS.filter((r) => r.roles.includes(role)).map((r) => r.text), ...praiseV3For(role, deedsV3)];
    assert.deepEqual(Array.from(all, () => buildGreeting(ctx, rng)).sort(), [...all].sort(), 'first everything once');
    const again = Array.from({ length: 400 }, () => buildGreeting(ctx, rng)).filter((t) => old.has(t) || PRAISE.has(t));
    assert.ok(again.length > 60 && again.length < 145, role + ' ' + again.length);
    for (let i = 0; i + all.length <= again.length; i++) assert.equal(new Set(again.slice(i, i + all.length)).size, all.length, role);
  }
});

// ---- telling the news

test('V3-22. 조건: 비 대사는 비 올 때만, 심야 대사는 심야에만, 구역 대사는 그 구역에서만, 공연 대사는 공연 중에만 나온다', () => {
  for (const l of LINES) {
    if (/^비 오는 날|^야간 순찰 때/.test(l.text)) assert.ok(isLocalV3(l), l.text);
    if (/지금쯤|지금 .*무대/.test(l.text)) assert.equal(l.busking, true, l.text);
  }
  for (const role of ROLES) for (const zone of ZONES) for (const [timeBand, clockMinutes] of HOURS) for (const weather of ['clear', 'cloudy', 'rain'] as const) {
    const ctx = context({ role, zone, timeBand, clockMinutes, weather }), playing = weather !== 'rain' && clockMinutes >= 900 && clockMinutes <= 1410, fitting = linesV3For(ctx);
    assert.ok(fitting.length >= 2, [role, zone, timeBand, weather].join(' '));
    for (const l of CAMPUS_LINES_V3[role]) {
      const right = (!l.zone || l.zone === zone) && (!l.bands || l.bands.includes(timeBand)) && (!l.sky || (l.sky === 'rain') === (weather === 'rain')) && (!l.busking || playing);
      assert.equal(fitting.includes(l), right, [zone, clockMinutes, weather, l.text].join(' | '));
    }
    const rng = stream(clockMinutes);
    for (let i = 0; i < 8; i++) for (const said of [buildGreeting(ctx, rng), buildGreetReply(ctx, rng)]) {
      assert.ok(said.length >= 10 && said.length <= 130, said);
      const line = LINES.find((l) => said.endsWith(l.text));
      if (line) assert.ok(line.role === role && fitting.some((l) => l.text === line.text), said);
    }
  }
});

test('V3-23. 소문이 실제 대화에 모두 나오고, 다 들려줄 때까지 겹치지 않으며, 기존 이야기도 남아 있다', () => {
  const told = new Set<string>();
  for (const role of ROLES) for (const zone of ZONES) for (const [timeBand, clockMinutes] of HOURS) for (const weather of ['clear', 'rain'] as const) {
    const ctx = context({ role, zone, timeBand, clockMinutes, weather }), rng = stream(3);
    const v2 = new Set(CAMPUS_LINES[role].map((l) => l.text)), round = Array.from({ length: 60 }, () => buildGreetReply(ctx, rng));
    const size = round.findIndex((t, i) => round.indexOf(t) < i);
    for (const l of linesV3For(ctx)) assert.ok(round.slice(0, size).includes(l.text), [role, zone, timeBand, weather, l.text].join(' | '));
    assert.ok(round.slice(0, size).some((t) => v2.has(t)), 'the second set is still told');
    for (let i = 1; i < round.length; i++) assert.notEqual(round[i], round[i - 1]);
    for (const t of round) if (NEWS.has(t)) told.add(t);
  }
  assert.deepEqual([...NEWS].filter((t) => !told.has(t)), []);
});

test('V3-24. 결정론: 같은 시드는 같은 대화를 만들고 Math.random과 시계는 쓰지 않는다', () => {
  const chat = (seed: number): string[] => {
    const rng = stream(seed), heard = new Set<string>(), deedsV3 = new Set(DEEDS);
    return ROLES.flatMap((role) => Array.from({ length: 6 }, () => [buildGreeting(context({ role, deedsV3, heard }), rng), buildGreetReply(context({ role, deedsV3, heard }), rng)]).flat());
  };
  const real = Math.random;
  Math.random = () => { throw new Error('Math.random was called'); };
  try {
    assert.deepEqual(chat(42), chat(42));
    assert.notDeepEqual(chat(42), chat(43));
  } finally { Math.random = real; }
  for (const file of ['dialogue_campus_v3.ts', 'dialogue_campus.ts', 'npc_talk.ts']) assert.doesNotMatch(read(file), /Math\.random|Date\.now/, file);
});

test('V3-25. 정본: 세이브 키와 마스크를 직접 적지 않고 주인 모듈에서 가져온다', () => {
  const source = read('dialogue_campus_v3.ts');
  for (const key of [VISITED_KEY, READ_KEY, TIPPED_KEY, COUNT_KEY, FED_KEY, DONE_KEY, BEST_STREAK_KEY, COMPLETE_KEY, ...COURSES.map((c) => recordKey(c.id))]) assert.ok(!source.includes("'" + key + "'"), key);
  for (const word of ['VISITED_KEY', 'visitedMask', 'ALL_VISITED', 'COURSES', 'recordKey', 'starsOf', 'COMPLETE_KEY', 'READ_KEY', 'readMask', 'ALL_READ', 'TIPPED_KEY', 'COUNT_KEY', 'tippedMask', 'ALL_TIPPED',
    'FED_KEY', 'fedMask', 'ALL_FED', 'DONE_KEY', 'BEST_STREAK_KEY', 'countOf']) assert.match(source, new RegExp('^import \\{[^}]*\\b' + word + '\\b[^}]*\\} from ', 'm'), word);
});

test('V3-26. 하위 호환: deedsV3가 없는 호출은 V2와 글자 하나, 난수 한 번까지 같다', () => {
  const hash = createHash('sha256'), deeds = new Set(RECOGNITIONS.map((r) => r.deed));
  const bands: readonly (readonly [TimeBand, number])[] = [['morning', 480], ['lunch', 750], ['afternoon', 960], ['late', 1350]];
  let calls = 0;
  for (const role of ROLES) for (const [timeBand, clockMinutes] of bands) for (const weather of ['clear', 'cloudy', 'rain'] as const) for (const zone of ZONES) for (const known of [NO_DEEDS, deeds]) {
    const random = createRandom(23).stream('npc'), rng = (): number => { calls++; return random(); };
    const { deedsV3: _, ...ctx } = context({ role, clockMinutes, timeBand, weather, zone, affinity: 2, deeds: known });
    for (let i = 0; i < 6; i++) hash.update(plain(buildGreeting(ctx, rng) + '|' + buildGreetReply(ctx, rng)) + '|' + calls + '\n');
  }
  // Taken from main 1a75620, before dialogue_campus_v3.ts existed.
  assert.deepEqual([calls, hash.digest('hex')], [29084, 'aff5a780873b1feba5b8c5b55835b97efb168590c64ff8cb0b926e4228632daf']);
});

// ---- in the running module

async function rig(progress: Record<string, number>, clockMinutes = 960) {
  const world = {
    bounds: { minX: -1200, minZ: -1200, maxX: 1200, maxZ: 1200 }, buildings: [], roads: [], pois: [], areas: [], points: [], holes: [], attribution: [],
    terrainHeight: () => 0, ground: () => ({ y: 0, normal: { x: 0, y: 1, z: 0 }, surface: 'sidewalk', placeId: null }),
    nearestRoad: () => null, building: () => null, buildingAt: () => null, buildingsIn: () => 0, findByName: () => [], registerFloor: () => () => {},
  } as unknown as Services['world'];
  const entities = createEntityStore(), events = createEventBus(() => {}), hud = emptyHud(), env = createEnvironment(), random = createRandom(42);
  hud.screen = 'playing';
  hud.money = 10_000;
  env.port.setClock(clockMinutes);
  env.port.setWeather('clear', 0);
  const saveOf = (p: Record<string, number>): SaveV1 => ({
    version: 1, seed: 1, savedAt: '2026-01-01T00:00:00.000Z', clockMinutes, player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: 10_000, credits: 0, warningPoints: 0 },
    missions: {}, collectibles: [], unlockedRespawns: [], progress: p,
  });
  const box = { reads: 0, stored: saveOf(progress) };
  const save: Services['save'] = { read() { box.reads++; return { status: 'ok', save: structuredClone(box.stored) }; }, write(s) { box.stored = structuredClone(s); }, clear() {} };
  let services!: Services;
  const s = services = {
    world, physics: { character: () => null, vehicle: () => null }, sim: createEmptySim(), materials: {}, environment: env.port, entities, events, input: { pressed: () => false, down: () => false, axis: () => 0 },
    assets: { has: () => false }, places: createPlaces(() => services, () => {}).registry, quality: createQuality('low'), save, hud, scene: new Scene(), camera: new PerspectiveCamera(),
    random: (name: string) => random.stream(name),
  } as unknown as Services;
  entities.spawn(EntityKind.Player, { authority: 'physics', archetype: 'player', position: { x: 0, y: 0, z: 0 }, health: 100, maxHealth: 100 });
  const mod = createNpcInteractions(s, { headless: true });
  await mod.init();
  let tick = 0;
  const step = (n: number): void => { for (let i = 0; i < n; i++) { tick++; mod.tick!.script!({ tick, dt: 1 / 60, timeS: tick / 60 }); mod.tick!.resolve!({ tick, dt: 1 / 60, timeS: tick / 60 }); events.flush(); } };
  const meet = (role: Role) => entities.spawn(EntityKind.Ped, { authority: 'script', archetype: 'resident', position: { x: 1.5, y: 0, z: 0 }, tags: new Set(['role:' + role]) });
  return { mod, box, step, meet, talk: npcInteractionsOf(s)!.talk, saveOf };
}

test('V3-27. 모듈: 여섯 활동 모두 세이브에서 대화창까지 이어지고, 대화 한 번에 세이브를 한 번만 읽는다', async () => {
  const people: readonly (readonly [DeedIdV3, Role])[] = [
    ['club_some', 'ta'], ['club_all', 'guard'], ['run_stars', 'rider'], ['run_ace', 'student_f'], ['history_some', 'professor'], ['history_all', 'graduate'], ['busk_some', 'barista'],
    ['busk_all', 'student_padding'], ['cat_some', 'nurse'], ['cat_all', 'shopkeeper'], ['delivery_first', 'student_m'], ['delivery_master', 'doctor'],
  ];
  assert.deepEqual(people.map(([deed]) => deed), DEEDS);
  for (const [deed, role] of people) {
    const r = await rig(CASES[deed][0]), who = r.meet(role);
    r.box.reads = 0;
    r.step(120);
    assert.equal(r.box.reads, 0, 'no talk');
    assert.ok(wordsFor(deed, role).includes(r.talk.openTalk(who)!.greeting), deed + ' ' + role);
    r.step(120);
    r.talk.choose(2);
    assert.equal(r.box.reads, 1, 'one look for one talk');
    r.mod.dispose();
  }
});

test('V3-28. 모듈: 게임 중에 이룬 업적을 저장 전에도 알아보고, 진행도는 건드리지 않는다', async () => {
  const r = await rig({}), rider = r.meet('rider'), progress: Record<string, number> = {};
  r.talk.attachGame({ g: { progress, money: 0, credits: 0 }, warning: { level: 0 } } as unknown as Game);
  r.box.reads = 0;
  assert.ok(!PRAISE.has(r.talk.openTalk(rider)!.greeting));
  r.talk.close();
  Object.assign(progress, CASES.delivery_master[0]);
  const before = structuredClone(progress);
  assert.ok(wordsFor('delivery_master', 'rider').includes(r.talk.openTalk(rider)!.greeting));
  assert.equal(r.box.reads, 0);
  assert.deepEqual(progress, before);
  r.talk.attachGame(null);
  r.mod.dispose();
});

test('V3-29. 모듈: 소문 묻기에서 새 소문이 나오고, 손상된 세이브에서도 선택지가 끝까지 돌아간다', async () => {
  const r = await rig({}), shop = r.meet('shopkeeper');
  r.talk.openTalk(shop);
  const told = Array.from({ length: 12 }, () => r.talk.choose(1).reply);
  assert.ok(told.filter((t) => NEWS.has(t)).length >= 3, told.join('\n'));
  assert.equal(deedsOf(r.box.stored.progress).size + deedsV3Of(r.box.stored.progress).size, 0, 'talking is no deed');
  r.mod.dispose();

  const bad = await rig({ [VISITED_KEY]: NaN, [READ_KEY]: -1, [TIPPED_KEY]: 2.5, [FED_KEY]: 99, [DONE_KEY]: '7' as unknown as number, [recordKey(first.id)]: -680 }), ta = bad.meet('ta');
  const ses = bad.talk.openTalk(ta)!;
  assert.ok(ses.greeting.length >= 10 && !PRAISE.has(ses.greeting));
  for (const id of [1, 2, 1, 3] as const) assert.ok(bad.talk.choose(id).reply.length > 0);
  bad.mod.dispose();
});
